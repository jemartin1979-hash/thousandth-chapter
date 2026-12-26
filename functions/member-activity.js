"use strict";
const HOUR_MS=3600000;
// Observational marker only; never used to grant application access. Store
// nothing about reading content, IP, device, or location. One timestamp update
// per account/hour across devices using the approval snapshot precondition.
async function recordActivity(request,{auth,db,reject,requireApprovedRecord,now=Date.now}){
 if(request.data?.download&&Object.keys(request.data).length===1)return recordDownload({...request,data:request.data.download},{auth,db,reject,requireApprovedRecord,now});
 if(Object.keys(request.data||{}).length)reject("invalid-argument","Activity takes no account parameters.");
 const {grant}=await requireApprovedRecord(request,{auth,db,reject});
 const current=grant.data(),time=now();
 if(current.deleting)reject("permission-denied","Account is not available.");
 if(Number.isSafeInteger(current.appLastActiveAtMs)&&current.appLastActiveAtMs<=time&&time-current.appLastActiveAtMs<HOUR_MS&&Number.isSafeInteger(current.appEnteredAtMs))
  return {recordedAtMs:current.appLastActiveAtMs};
 const initial=Number.isSafeInteger(current.appEnteredAtMs)&&current.appEnteredAtMs>0&&current.appEnteredAtMs<=time?current.appEnteredAtMs:time;
 try{await grant.ref.update({appEnteredAtMs:initial,appLastActiveAtMs:time},{lastUpdateTime:grant.updateTime})}
 catch(e){if(e?.code===9||e?.code===5)reject("aborted","Account changed. Reopen your library.");throw e}
 return {recordedAtMs:time};
}
module.exports={HOUR_MS,recordActivity};

const reasons=new Set(['noCache','noCheckpoint','epochChanged','cacheUnreadable','noGrant','incompatibleCache','invalidFeed','pendingSave','forced']);
async function recordDownload(request,{auth,db,reject,requireApprovedRecord,now=Date.now}){
 const d=request.data;
 const numeric=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647;
 if(!d||Object.keys(d).length!==10||!reasons.has(d.reason)||!['android','ios','web'].includes(d.platform)||
    ![d.build,d.priorBuild].every(x=>typeof x==='string'&&/^(?:unknown|[0-9]{1,10})$/.test(x))||
    typeof d.version!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(d.version)||
    ![d.books,d.pages,d.requests,d.durationMs].every(numeric)||!d.requests||d.pages>d.requests||
    typeof d.complete!=='boolean'||(d.complete&&!d.pages)||d.books>d.pages*250)
   reject('invalid-argument','Invalid download summary.');
 const {uid,grant}=await requireApprovedRecord(request,{auth,db,reject});
 if(grant.data()?.deleting)reject('permission-denied','Unavailable.');
 const ref=db.doc('libraryDownloadReportsV1/'+uid);
 const received=now();
 await db.runTransaction(async tx=>{
   const old=(await tx.get(ref)).data()?.events||[];
   if(old.filter(e=>e.received>received-60000).length>=10)reject('resource-exhausted','Too many summaries.');
   const events=[{...d,received},...old].sort((a,b)=>b.received-a.received).slice(0,20);
   tx.set(ref,{received:events[0].received,events});
 });
 return {recorded:true};
}
