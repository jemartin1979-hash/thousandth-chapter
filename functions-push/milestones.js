'use strict';
const {liveWork}=require('./live-work');
const {createHash} = require('node:crypto');
const {channelChoices} = require('./alert-channels');

const kinds = ['readingGoal', 'collectionGoal'];

function optedIn(preferences, kind) {
  const {push, email} = channelChoices(preferences, kind);
  return push || email;
}
function target(settings, kind, year) {
  const n = Number(kind === 'readingGoal' ? settings?.goals?.[year] ?? 0 : settings?.ownershipGoal ?? 1000);
  return Number.isSafeInteger(n) && n > 0 && n <= (kind === 'readingGoal' ? 10000 : 100000) ? n : 0;
}
function key(kind, year, n) {
  return kind === 'readingGoal' ? 'reading:'+year+':'+n : 'collection:'+n;
}
function counts(book, year) {
  return {
    collectionGoal: Number(Boolean(book?.owned && !book.borrowed && !/audio|ebook|e-book|kindle|digital/i.test(book.format || ''))),
    readingGoal: Array.isArray(book?.readings) ? book.readings.filter(r =>
      typeof r?.finished === 'string' && r.finished.startsWith(String(year))).length : 0
  };
}
const micros = stamp => stamp.seconds * 1e6 + Math.floor(stamp.nanoseconds / 1000);

function milestoneService({db, deliverAlert, project, now = Date.now}) {
  const active = () => project() === 'thousandth-chapter-dev';
  const prefs = uid => db.doc('users/'+uid+'/preferences/notifications');
  const settings = uid => db.doc('users/'+uid+'/preferences/library');
  const approval = uid => db.doc('approvedUsers/'+uid);
  const state = uid => db.doc('goalMilestoneStatesV1/'+uid);
  async function totals(tx, uid, year) {
    // Cover and signature photos are large. Only read fields used by the Goals page.
    const books = await tx.get(db.collection('users/'+uid+'/books').select('owned','borrowed','format','readings'));
    const sum = {readingGoal:0, collectionGoal:0};
    for (const book of books.docs) {
      const amount = counts(book.data(), year);
      for (const kind of kinds) sum[kind] += amount[kind];
    }
    return sum;
  }
  async function enqueue(uid) {
    const id=createHash('sha256').update('live:'+uid).digest('hex');
    return liveWork(db,db.doc('goalMilestoneWorkV1/'+id),{uid},process,now);
  }
  async function bookEvent(event) {
    if (!active()) return;
    const {uid} = event.params;
    const year = new Date(now()).getUTCFullYear();
    const before = counts(event.data.before.data(), year), after = counts(event.data.after.data(), year);
    const increased = kinds.filter(k => after[k] > before[k]);
    if (!increased.length) return;
    const preferences = (await prefs(uid).get()).data();
    if (!increased.some(k => optedIn(preferences,k)))return;
    // Only count the library when a goal might actually have been reached.
    // Each upward change consumes the last verified gap. Replays can only
    // advance the verification, never award a goal without checking totals.
    const check=await db.runTransaction(async tx=>{
      const prior=(await tx.get(state(uid))).data()||{};
      let needed=false;
      for(const kind of increased){
        if(!optedIn(preferences,kind))continue;
        const r=prior[kind];
        if(!r||kind==='readingGoal'&&r.year!==year){needed=true;continue}
        if(!r.enabled||r.settled)continue;
        const gap=(r.gap||0)-(after[kind]-before[kind]);
        if(gap<=0)needed=true;
        tx.set(state(uid),{[kind]:{...r,gap:Math.max(0,gap)}},{merge:true});
      }
      return needed;
    });
    if(check)await enqueue(uid);
  }
  async function preferencesEvent(event) {
    if (!active()) return;
    const {uid,preferenceId} = event.params;
    if (!['notifications','library'].includes(preferenceId)) return;
    const before = event.data.before, after = event.data.after;
    const stamp = after.updateTime || before.updateTime?.constructor.fromMillis(Date.parse(event.time));
    if (!stamp) return;
    const year = new Date(stamp.toMillis()).getUTCFullYear();
    const changed = kinds.filter(k => preferenceId === 'notifications'
      ? optedIn(before.data(),k) !== optedIn(after.data(),k)
      : target(before.data(),k,year) !== target(after.data(),k,year));
    if (!changed.length) return;
    // A delayed opt-in event must see the books at opt-in, even if an import has since finished.
    // Firestore retains exact historical snapshots for one hour. A later retry starts conservatively
    // from the current collection without announcing milestones that might predate enrollment.
    const options = {readOnly:true};
    if (now() - stamp.toMillis() < 55*60*1000) options.readTime = stamp;
    const baseline = await db.runTransaction(async tx => {
      const [preferences,library,grant] = await Promise.all([tx.get(prefs(uid)),tx.get(settings(uid)),tx.get(approval(uid))]);
      const enabled = changed.filter(k => grant.data()?.enabled === true && optedIn(preferences.data(),k));
      const sum = enabled.length ? await totals(tx,uid,year) : {};
      return Object.fromEntries(changed.map(k => {
        const n = target(library.data(),k,year);
        return [k,{at:micros(stamp),key:key(k,year,n),year,gap:Math.max(0,n-(sum[k]||0)),enabled:enabled.includes(k),settled:!n || !(sum[k] < n)}];
      }));
    }, options);
    await db.runTransaction(async tx => {
      const saved = (await tx.get(state(uid))).data() || {};
      const changes = Object.fromEntries(Object.entries(baseline).filter(([k,v])=> v.at > (saved[k]?.at ?? -1)));
      if (Object.keys(changes).length) tx.set(state(uid),changes,{merge:true});
    });
    if (changed.some(k=>baseline[k].enabled && !baseline[k].settled)) await enqueue(uid);
  }
  async function process(item) {
    const {uid} = item.data(), year = new Date(now()).getUTCFullYear();
    const {alerts, initial, repairs={}, checkedVersion} = await db.runTransaction(async tx => {
      const [saved,preferences,library,grant] = await Promise.all([
        tx.get(state(uid)),tx.get(prefs(uid)),tx.get(settings(uid)),tx.get(approval(uid))
      ]);
      if (grant.data()?.enabled !== true) return {alerts:[],initial:{},repairs:{}};
      const pending = [], missing = [];
      for (const kind of kinds) {
        const record = saved.data()?.[kind], n = target(library.data(),kind,year);
        if (!n || !optedIn(preferences.data(),kind)) continue;
        const eventId = key(kind,year,n);
        if (!record) { missing.push({kind,n,eventId}); continue; }
        if (!record.enabled) continue;
        // A new calendar year's counter starts at zero; an existing opt-in carries forward.
        const newYear = kind === 'readingGoal' && record.year < year;
        if (newYear || (record.key === eventId && !record.settled))
          pending.push({kind,n,eventId,at:record.at,record});
      }
      if (!pending.length && !missing.length) return {alerts:[],initial:{},repairs:{}};
      const sum = await totals(tx,uid,year);
      // An account that already opted in before deployment gets a baseline, not historical awards.
      const initial = Object.fromEntries(missing.map(({kind,n,eventId})=>
        [kind,{at:-1,key:eventId,year,enabled:true,gap:Math.max(0,n-sum[kind]),settled:sum[kind]>=n}]));
      // A premature gap (e.g. a replay or a removed book) must not remain at zero.
      // Record the verified remaining distance, including on year rollover.
      const repairs=Object.fromEntries(pending.filter(r=>sum[r.kind]<r.n).map(r=>[r.kind,{...r.record,key:r.eventId,year,gap:r.n-sum[r.kind],settled:false}]));
      return {alerts:pending.filter(alert=>sum[alert.kind] >= alert.n),initial,repairs,checkedVersion:saved.updateTime};
    }, {readOnly:true});
    if (Object.keys(initial).length || Object.keys(repairs).length) await db.runTransaction(async tx=>{
      const current = await tx.get(state(uid)), existing=current.data() || {};
      const entries = Object.fromEntries(Object.entries(initial).filter(([k])=>!existing[k]));
      // Do not overwrite a concurrent book-event decrement, new target, opt-out,
      // or another repair. The later worker will verify if still necessary.
      if(checkedVersion&&current.updateTime&&checkedVersion.isEqual(current.updateTime))Object.assign(entries,repairs);
      if (Object.keys(entries).length) tx.set(state(uid),entries,{merge:true});
    });
    for (const {kind,eventId,at} of alerts) {
      await deliverAlert({uid,kind,eventId});
      await db.runTransaction(async tx=>{
        const current = (await tx.get(state(uid))).data()?.[kind];
        if (current?.at === at && current.enabled)
          tx.set(state(uid),{[kind]:{...current,key:eventId,year,settled:true}},{merge:true});
      });
    }
    // All writes after the end of this window enqueue into a different document.
    if(!item.data().pass)await item.ref.delete();
  }
  async function flush() {
    if (!active()) return;
    const due = await db.collection('goalMilestoneWorkV1').where('dueAt','<=',now()).limit(100).get();
    let failure;
    for (const item of due.docs) {
      try { if(item.data().pass)await liveWork(db,item.ref,null,process,now);else await process(item); } catch (e) { failure ||= e; }
    }
    if (failure) throw failure;
  }
  return {bookEvent,preferencesEvent,flush};
}
module.exports = {milestoneService};
