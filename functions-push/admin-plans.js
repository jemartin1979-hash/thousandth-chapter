'use strict';
const {createHash, randomUUID} = require('node:crypto');
const {OWNER_UID, OWNERS_EMAIL} = require('./beta-owner');
const {resolveSubscriptionAccess} = require('./subscription-access');

const hash = value => createHash('sha256').update(value).digest('hex');
const adminPlan = access => access.membershipType === 'betaTester' ? 'betaTester' : access.plan;
const plans = ['betaTester','free', 'monthly', 'annual', 'lifetime'];
const grantPath = uid => 'subscriptionEntitlements/' + uid;
const emailKey = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const version = snap => snap.updateTime ? [snap.updateTime.seconds, snap.updateTime.nanoseconds] : null;

function termEnd(plan, now) {
  if (plan === 'lifetime') return null;
  // Use the same UTC day and time, clamped to the target month's last day.
  const end = new Date(now), day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + (plan === 'monthly' ? 1 : 12), 1);
  const last = new Date(end);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, last.getUTCDate()));
  return end.getTime();
}
function managed(row) {
  return row?.store === 'ttc-beta' && row.environment === 'production' &&
    typeof row.revoked === 'boolean' && !row.recurringStore && !row.superseded &&
    (row.plan === 'lifetime' || (row.ownerAssigned === true &&
      ['monthly','annual'].includes(row.plan) && Number.isSafeInteger(row.paidThroughMs) && row.paidThroughMs > 0));
}
// Count the current effective grant once. Never infer payment from the badge,
// a non-null expiration, or the word 'billing' on an owner-issued grant.
function classification(raw,access){
 const plan=adminPlan(access);
 if(!raw)return {level:'free',funding:'free'};
 if(raw.environment==='sandbox')return {level:'sandbox',funding:'review'};
 if(access.tier==='free'){
  if(raw.revoked===true||access.archive)return {level:'free',funding:'free'};
  return {level:'unverified',funding:'review'};
 }
 if(raw.environment!=='production'||raw.source!=='billing')return {level:plan,funding:'review'};
 if(raw.store==='ttc-beta')return {level:plan,funding:'complimentary'};
 if(!['app-store','google-play'].includes(raw.store)||raw.ownerAssigned===true)
  return {level:plan,funding:'review'};
 if(raw.funding==='complimentary')return {level:plan,funding:'complimentary'};
 if(raw.funding!=='paid')return {level:plan,funding:'review'};
 return {level:plan==='lifetime'&&raw.lifetimeOffer==='founding'?'founding':plan,funding:'paid'};
}
function memberPlan(member, email, snap, now) {
  const raw = snap.data(), uid = member.id;
  const access = resolveSubscriptionAccess(raw, now);
  const editable = uid !== OWNER_UID && !!email && !OWNERS_EMAIL(email) && member.data().enabled === true &&
    (!raw || (raw.source === 'billing' && managed(raw)));
  // This is an optimistic concurrency check. Owner verification is mandatory independently.
  const revision = editable ? hash(JSON.stringify([uid, emailKey(email), version(member),
    version(snap), access.plan, access.paidThroughMs, raw?.revoked])) : null;
  return {...classification(raw,access),plan:adminPlan(access), paidThroughMs:access.paidThroughMs, archive:access.archive?.plan || null,
    storeManaged:['app-store','google-play'].includes(raw?.store) || !!raw?.recurringStore, revision};
}
async function readPlans(db, docs) {
  const snaps = docs.length ? await db.getAll(...docs.map(d=>db.doc(grantPath(d.id)))) : [];
  const byPath = new Map(snaps.map(s=>[s.ref.path,s]));
  return uid => {
    const snap = byPath.get(grantPath(uid));
    if (!snap) throw Error('Incomplete account lookup.');
    return snap;
  };
}
async function countPlans({db, documentId, auth},report=false) {
  // The report's counts and member identities are produced from the same
  // read-only snapshot. The popup never scans approvedUsers or grants again.
  const result=await db.runTransaction(async tx => {
    const counts = {betaTester:0, free:0, monthly:0, annual:0, lifetime:0}, now = Date.now();
    const levels=Object.fromEntries(['free','betaTester','monthly','annual','founding','lifetime','sandbox','unverified'].map(k=>
      [k,{free:0,paid:0,complimentary:0,review:0}]));
    const membershipMembers=[];
    let query = db.collection('approvedUsers').where('enabled','==',true).orderBy(documentId());
    query=(report?query.select('email'):query.select()).limit(200);
    let cursor;
    do {
      const page = await tx.get(cursor ? query.startAfter(cursor) : query);
      if (!page.size) break;
      const grants = await tx.getAll(...page.docs.map(d=>db.doc(grantPath(d.id))));
      const byPath=new Map(grants.map(s=>[s.ref.path,s]));
      if (grants.length !== page.size || byPath.size!==page.size) throw Error('Incomplete account lookup.');
      for (const member of page.docs) {
        const s=byPath.get(grantPath(member.id));
        if(!s)throw Error('Incomplete account lookup.');
        const raw=s.data(),access=resolveSubscriptionAccess(raw,now);
        counts[adminPlan(access)]++;
        if(report){
          const {level,funding}=classification(raw,access);
          levels[level][funding]++;
          membershipMembers.push({uid:member.id,email:emailKey(member.data()?.email),level,funding});
        }
      }
      cursor = page.size === 200 ? page.docs.at(-1).id : null;
    } while (cursor);
    if(!report)return counts;
    const sold=(await tx.get(db.doc('billingStats/foundingLifetime'))).data()?.sold ?? 0;
    if(!Number.isSafeInteger(sold)||sold<0||sold>500)throw Error('Invalid founding count.');
    return {levels,asOf:now,foundingSold:sold,membershipMembersVersion:1,membershipMembers};
  }, {readOnly:true});
  if(report&&auth?.getUsers){
    // Legacy grants sometimes lack an email. Only those use an Auth lookup,
    // outside the Firestore transaction. Never read private library/profile data.
    const missing=result.membershipMembers.filter(m=>!m.email);
    for(let i=0;i<missing.length;i+=100){
      const batch=missing.slice(i,i+100);
      try{
        const {users}=await auth.getUsers(batch.map(({uid})=>({uid})));
        const emails=new Map(users.map(u=>[u.uid,emailKey(u.email)]));
        for(const item of batch)item.email=emails.get(item.uid)||'';
      }catch{/* The count still reconciles; the console displays the account ID. */}
    }
  }
  return result;
}
async function setMemberPlan({db, auth, fail, timestamp}, data) {
  const {uid, email, plan, revision} = data;
  if (Object.keys(data).some(key=>!['uid','email','plan','revision'].includes(key)) ||
      typeof uid !== 'string' || !uid || uid.length > 128 || uid.includes('/') || uid === OWNER_UID ||
      !emailKey(email) || OWNERS_EMAIL(emailKey(email)) || !plans.includes(plan) ||
      typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))
    fail('invalid-argument','Choose a valid member and plan.');
  const live = await auth.getUser(uid);
  if (live.uid !== uid || live.disabled || !live.emailVerified || emailKey(live.email) !== emailKey(email))
    fail('failed-precondition','Account changed. Refresh App Access.');
  const grant = db.doc(grantPath(uid)), purchases = db.collection('billingPurchases');
  // Use the existing complimentary grant key so an old Lifetime row cannot resurface.
  const receipt = purchases.doc(hash('production:ttc-beta:' + uid));
  const log = db.doc('ownerPlanHistory/' + randomUUID());
  return db.runTransaction(async tx => {
    const [owner, member, entitlement, existing, all] = await Promise.all([
      tx.get(db.doc('approvedUsers/' + OWNER_UID)), tx.get(db.doc('approvedUsers/' + uid)),
      tx.get(grant), tx.get(receipt), tx.get(purchases.where('uid','==',uid))
    ]);
    const now = Date.now(), approval = member.data(), row = existing.data(), prior = entitlement.data();
    if (owner.data()?.enabled !== true || approval?.enabled !== true ||
        (approval.email && emailKey(approval.email) !== emailKey(email)))
      fail('failed-precondition','Access changed. Refresh App Access.');
    const current = memberPlan(member, email, entitlement, now);
    if (current.revision !== revision || current.plan === plan)
      fail('failed-precondition','Plan changed or unavailable. Refresh App Access.');
    if (all.docs.some(s=>s.id !== receipt.id) ||
        (row && (row.uid !== uid || !managed(row) || row.input != null || row.nextCheckMs != null)) ||
        (prior && (!row || prior.membershipType !== row.membershipType || prior.plan !== row.plan || prior.paidThroughMs !== row.paidThroughMs || prior.revoked !== row.revoked)) ||
        (!prior && row && !row.revoked))
      fail('failed-precondition','A store purchase or conflicting grant needs review. No change was made.');
    const revoked = plan === 'free';
    const accessPlan = plan === 'betaTester' ? 'lifetime' : plan;
    const next = {...(plan === 'betaTester' ? {membershipType:'betaTester'} : {}), environment:'production', store:'ttc-beta', ownerAssigned:true, revoked,
      plan:revoked ? prior.plan : accessPlan, paidThroughMs:revoked ? prior.paidThroughMs : termEnd(accessPlan, now),
      ...(revoked ? {freeSinceMs:now} : {})};
    tx.set(receipt, {...next, uid, checkedAt:now, input:null, nextCheckMs:null});
    tx.set(grant, {...next, source:'billing', recurringStore:null});
    tx.create(log, {uid, owner:OWNER_UID, changedAt:timestamp(), previous:current.plan,
      previousEnd:prior?.paidThroughMs ?? null, previousGrant:prior?.plan ?? null,
      previousRevoked:prior?.revoked ?? null, plan, end:revoked ? null : next.paidThroughMs});
    return {plan};
  });
}
module.exports = {readPlans, memberPlan, countPlans, setMemberPlan, termEnd};
