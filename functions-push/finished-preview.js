'use strict';
// Derived IDs only (no stored book content). All calls must first verify the
// current live sharing scope AND both subscriptions in the calling transaction.
const MAX_AGE=6*60*60*1000,MAX_SCAN=1000;
const lastFinished=b=>(Array.isArray(b?.readings)?b.readings.map(r=>typeof r?.finished==='string'?r.finished.slice(0,10):'').filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1):'')||'';
function rank(docs,limit=21) {
 return docs.map(d=>({id:d.id,day:lastFinished(d.data())})).filter(r=>r.day)
  .sort((a,b)=>b.day.localeCompare(a.day)||a.id.localeCompare(b.id)).slice(0,limit);
}
const valid=(row,version,now)=>row?.schema===1&&row.version===version&&
 Number.isSafeInteger(row.at)&&now>=row.at&&now-row.at<MAX_AGE&&
 Array.isArray(row.ids)&&row.ids.length<=21&&new Set(row.ids.map(r=>r.id)).size===row.ids.length&&
 row.ids.every(r=>typeof r.id==='string'&&r.id.length<=150&&!r.id.includes('/')&&/^\d{4}-\d{2}-\d{2}$/.test(r.day))&&typeof row.truncated==='boolean';

// On cache hit, return the live documents, NOT saved contents. The event feed
// is eventually consistent: unchanged recent previews can be a few seconds
// behind a newly finished book while its trigger is pending. Full shelf reads
// are deliberately not served by this projection. Missing/changed selected
// docs always rebuild, including a deletion before its marker arrives.
async function finishedPreview({db,tx,uid,source,now}){
 const feed=db.collection('users/'+uid+'/bookChangesV1');
 const head=await tx.get(feed.orderBy('changedAt','desc').limit(1));
 const doc=head.docs[0],marker=doc?.data();
 // Do not build/reuse a projection unless the change-feed marker is present.
 const version=typeof marker?.token==='string'&&marker?.changedAt?
   JSON.stringify([doc.id,marker.token,marker.changedAt.seconds,marker.changedAt.nanoseconds]):null;
 const ref=db.doc('users/'+uid+'/bookChangesV1/_server/projections/finishedPreviewV1');
 if(version){
  const saved=(await tx.get(ref)).data();
  if(valid(saved,version,now)){
   const docs=await Promise.all(saved.ids.map(r=>tx.get(source.doc(r.id))));
   if(docs.every((d,i)=>d.exists&&lastFinished(d.data())===saved.ids[i].day)){
    return {rows:docs.map(d=>d.data()),truncated:saved.truncated,cacheHit:true};
   }
  }
 }
 const snap=await tx.get(source.limit(MAX_SCAN+1));
 const docs=snap.docs.slice(0,MAX_SCAN),ids=rank(docs),byId=new Map(docs.map(d=>[d.id,d]));
 const truncated=snap.docs.length>MAX_SCAN||ids.length>20;
 // The calling transaction still has reads to perform; defer the write until
 // it has read all fields. Never write a projection for an unversioned feed.
 return {rows:ids.map(r=>byId.get(r.id).data()),truncated,cacheHit:false,
  persist:version?()=>tx.set(ref,{schema:1,version,at:now,ids,truncated}):null};
}
module.exports={finishedPreview,lastFinished,rank,valid};
