'use strict';

const { hash, InvalidPurchase } = require('./stores');
const minute = 60000, day = 1440 * minute;
const key = (mode, store, id) => hash([mode, store, id].join(':'));
// The private ledger retains the verified deadlines. The existing access document
// exposes the effective cutoff to Firestore, web and offline mobile checks.
const cutoff = row => row.graceUntilMs ?? row.paidThroughMs;
const active = (row, now) => row && !row.revoked && (row.plan === 'lifetime' || cutoff(row) > now);

function selectGrant(rows, now) {
  // Prefer Lifetime, then the longest remaining term. If all have expired,
  // preserve the most recent plan's specific archive and CSV rights.
  const candidates = rows.filter(r => r.environment === 'production' && !r.revoked && !r.superseded);
  const rank = r => r.plan === 'lifetime' ? Infinity : cutoff(r);
  candidates.sort((a,b) => rank(b) - rank(a) || b.checkedAt - a.checkedAt);
  const winner = candidates[0];
  if (!winner) return null;
  const { store, plan } = winner;
  const paidThroughMs = cutoff(winner);
  const recurring = candidates.find(r => r.store !== 'ttc-beta' && r.plan !== 'lifetime' && active(r, now));
  return { source:'billing', environment:'production', store, plan, paidThroughMs, revoked:false,
    ...(store === 'ttc-beta' && winner.ownerAssigned === true ? {ownerAssigned:true} : {}),
    ...(store==='ttc-beta' && winner.membershipType==='betaTester' ? {membershipType:'betaTester'} : {}),
    ...(winner.funding ? {funding:winner.funding} : {}),
    ...(winner.foundingNumber ? {lifetimeOffer:'founding'} : {}),
    // This marker describes the existing access deadline. It can never extend it.
    ...(winner.graceUntilMs > now && plan !== 'lifetime' ? {inGracePeriod:true} : {}),
    recurringStore:recurring?.store || null };
}

function nextCheck(row, now) {
  if (row.superseded) return null;
  // Paused or suspended recurring subscriptions may return to good standing.
  if (row.revoked && row.plan === 'lifetime') return null;
  if (row.plan === 'lifetime') return now + 6 * 60 * minute;
  if (row.graceUntilMs > now) return Math.min(row.graceUntilMs, now + 5 * minute);
  // A store can still recover a payment after the normal expired-record window.
  // This scheduling flag stays in the private ledger and never authorizes access.
  if (row.billingRetry === true) return now + (now - cutoff(row) < day ? 15 : 60) * minute;
  if (row.paidThroughMs > now) return Math.min(row.paidThroughMs, now + 4 * 60 * minute);
  // Allow for delayed renewals, then stop querying expired tokens.
  if (now - cutoff(row) > 45 * day) return null;
  return now + (now - cutoff(row) < day ? 15 * minute : day);
}

function ledger(db, clock = Date.now) {
  const purchases = db.collection('billingPurchases');
  async function save(uid, entry, tester = false, background = false, checkTester = null) {
    const { environment, store, id, replaces, checkedAt } = entry;
    const doc = purchases.doc(key(environment,store,id));
    const projection = db.doc('subscriptionEntitlements/' + uid);
    return db.runTransaction(async tx => {
      const [previous, approval, grant, owned] = await Promise.all([
        tx.get(doc), tx.get(db.doc('approvedUsers/' + uid)), tx.get(projection),
        tx.get(purchases.where('uid','==',uid)),
      ]);
      if (checkTester) await checkTester(tx);
      const old = previous.data();
      if ((!background && approval.data()?.enabled !== true) || (old && old.uid !== uid))
        throw new InvalidPurchase();
      if (old && (old.superseded || old.checkedAt > checkedAt)) return grant.data();
      const now = clock();
      const rows = new Map(owned.docs.map(s => [s.id,s.data()]));
      // Count a verified, positive-price founding receipt once, outside the
      // normal refresh path. Never give away a slot for a sandbox or manual grant.
      const founding=environment==='production' && entry.plan==='lifetime' &&
        ['app-store','google-play'].includes(store) && entry.input?.productId==='ttc.premium.founding';
      let foundingNumber=founding?old?.foundingNumber:null;
      if(founding&&!entry.revoked&&entry.funding==='paid'&&!foundingNumber&&!old?.overflow){
        const counter=db.doc('billingStats/foundingLifetime');
        const state=await tx.get(counter);
        const sold=state.exists?state.data().sold:0;
        if(!Number.isSafeInteger(sold)||sold<0||sold>500)throw Error('Invalid founding ledger.');
        // A completed store charge always retains lifetime access, even on a
        // last-slot race. Stop presenting the offer once all 500 are issued.
        if(sold<500){foundingNumber=sold+1;tx.set(counter,{sold:foundingNumber});}
        else foundingNumber=-1;
      }
      const displaced = replaces && key(environment,store,replaces);
      if (displaced && displaced !== doc.id) {
        const ancestor = purchases.doc(displaced);
        const prior = (await tx.get(ancestor)).data();
        if (prior && prior.uid !== uid) throw new InvalidPurchase();
        // A linked Play token can be restored later. Keep a tombstone even
        // if the user never opened TTC on the device that bought it.
        const replaced = { ...prior, uid, superseded:true, nextCheckMs:null };
        rows.set(displaced,replaced);
        tx.set(ancestor,replaced);
      }
      const { plan, paidThroughMs, revoked, input } = entry;
      const row = { uid, environment, store, checkedAt, plan, paidThroughMs, revoked, input:input || null };
      if(foundingNumber>0)row.foundingNumber=foundingNumber;
      if(foundingNumber===-1||old?.overflow)row.overflow=true;
      if(entry.funding)row.funding=entry.funding;
      else if(old?.funding&&plan==='lifetime'&&old.input?.productId===input?.productId)row.funding=old.funding;
      if (entry.graceUntilMs != null) row.graceUntilMs = entry.graceUntilMs;
      if (entry.billingRetry === true) row.billingRetry = true;
      row.nextCheckMs = tester || environment !== 'production' ? null : nextCheck(row, now);
      if (entry.acknowledge) row.nextCheckMs = Math.min(row.nextCheckMs ?? Infinity,now + 2 * minute);
      tx.set(doc,row);
      if (environment !== 'production') return null;
      rows.set(doc.id,row);
      // Keep any existing server-issued grants across the migration.
      const prior = grant.data();
      if (prior && prior.source !== 'billing' && prior.environment === 'production' && !prior.revoked) {
        const imported = { ...prior, uid, checkedAt:0, nextCheckMs:null };
        rows.set('legacy',imported);
        tx.set(purchases.doc(key('production','legacy',uid)),imported);
      }
      const best = selectGrant([...rows.values()],now);
      if (best) tx.set(projection,best);
      else if (prior?.source === 'billing') tx.delete(projection);
      return best;
    });
  }

  async function verify(uid, input, mode, lookup, background = false) {
    const checkedAt = clock();
    const verified = await lookup(input,uid,mode,checkedAt);
    const grant = await save(uid,{ ...verified, store:input.store, environment:mode, checkedAt, input },false,background);
    // The durable transaction must commit first. A failed acknowledgement
    // leaves a scheduled retry and a store receipt that can be restored.
    if (verified.acknowledge) await verified.acknowledge();
    return { verified:true, sandbox:mode === 'sandbox', active:!!active(grant,clock()), plan:verified.plan };
  }

  async function setTester(uid, enabled, checkTester) {
    if (!uid || typeof enabled !== 'boolean' || (enabled && typeof checkTester !== 'function')) throw new InvalidPurchase();
    return save(uid,{ id:uid, store:'ttc-beta', environment:'production', plan:'lifetime',
      revoked:!enabled, paidThroughMs:null, checkedAt:clock() },true,!enabled,checkTester);
  }

  async function refresh(mode, lookup) {
    const due = await purchases.where('nextCheckMs','>',0).where('nextCheckMs','<=',clock())
      .orderBy('nextCheckMs').limit(100).get();
    let failures = 0;
    const queue = [...due.docs];
    async function worker() {
      while (queue.length) {
        const snap = queue.shift(), row = snap.data();
        try {
          if (row.environment !== mode) throw new Error('Other environment');
          await verify(row.uid,row.input,mode,lookup,true);
        } catch {
          failures++;
          // A network failure must never revoke an entitlement or extend its term.
          await snap.ref.update({ nextCheckMs:clock()+5*minute },{lastUpdateTime:snap.updateTime})
            .catch(e => { if (e.code !== 9) throw e; });
        }
      }
    }
    await Promise.all(Array.from({length:8},worker));
    return { count:due.size, failures };
  }
  return { verify, setTester, refresh };
}
module.exports = { ledger, selectGrant, nextCheck, active };
