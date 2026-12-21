'use strict';
// Derived IDs only (no stored book content). All calls must first verify the
// current live sharing scope AND both subscriptions in the calling transaction.
const {randomUUID}=require('node:crypto');
const MAX_AGE=6*60*60*1000,MAX_SCAN=1000;
const lastFinished=b=>(Array.isArray(b?.readings)?b.readings.map(r=>typeof r?.finished==='string'?r.finished.slice(0,10):'').filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1):'')||'';
// Firestore returns the authoritative document order; stable sort preserves
// the legacy order for identical finished dates (including mixed-case IDs).
function rank(docs,limit=21) {
 return docs.map(d=>({id:d.id,day:lastFinished(d.data())})).filter(r=>r.day)
  .sort((a,b)=>b.day.localeCompare(a.day)).slice(0,limit);
}
const valid=(row,now)=>row?.schema===2&&typeof row.version==='string'&&row.version.length>0&&
 Number.isSafeInteger(row.at)&&now>=row.at&&now-row.at<MAX_AGE&&
 Array.isArray(row.ids)&&row.ids.length<=21&&row.ids.every(r=>r&&typeof r.id==='string'&&r.id.length<=150&&!r.id.includes('/')&&/^\d{4}-\d{2}-\d{2}$/.test(r.day))&&
 new Set(row.ids.map(r=>r.id)).size===row.ids.length&&typeof row.truncated==='boolean';
const projectionRef=(db,uid)=>db.doc('users/'+uid+'/bookChangesV1/_server/projections/finishedPreviewV2');
// This writes only when the most recent completed date changes, not on a note,
// cover, reading-progress edit, or ordinary unstarted-book addition. Deletion
// of a finished book invalidates too. Replay safely invalidates again.
async function invalidateFinishedPreview(db,event){
 const before=lastFinished(event.data?.before?.data()),after=lastFinished(event.data?.after?.data());
 if(before===after)return false;
 await projectionRef(db,event.params.uid).set({schema:2,version:randomUUID(),at:0,ids:[],truncated:false});
 return true;
}

// On cache hit, return the live documents, NOT saved contents. The event feed
// is eventually consistent: unchanged recent previews can be a few seconds
// behind a newly finished book while its trigger is pending. Full shelf reads
// are deliberately not served by this projection. Missing/changed selected
// docs always rebuild, including a deletion before its marker arrives.
async function finishedPreview({db,tx,uid,source,now}){
 const ref=projectionRef(db,uid);
 const saved=(await tx.get(ref)).data();
 if(valid(saved,now)){
  const docs=await Promise.all(saved.ids.map(r=>tx.get(source.doc(r.id))));
  if(docs.every((d,i)=>d.exists&&lastFinished(d.data())===saved.ids[i].day)){
   return {rows:docs.map(d=>d.data()),truncated:saved.truncated,cacheHit:true};
  }
 }
 const snap=await tx.get(source.limit(MAX_SCAN+1));
 const docs=snap.docs.slice(0,MAX_SCAN),ids=rank(docs),byId=new Map(docs.map(d=>[d.id,d]));
 const truncated=snap.docs.length>MAX_SCAN||ids.length>20;
 // The calling transaction still has reads to perform; defer the write until
 // it has read all fields. A concurrent invalidation conflicts with the
 // transaction read, causing retry against the latest state.
 return {rows:ids.map(r=>byId.get(r.id).data()),truncated,cacheHit:false,
  persist:()=>tx.set(ref,{schema:2,version:randomUUID(),at:now,ids,truncated})};
}
module.exports={finishedPreview,lastFinished,rank,valid,invalidateFinishedPreview};
