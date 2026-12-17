"use strict";
const HOUR_MS=3600000;
// Observational marker only; never used to grant application access. Store
// nothing about reading content, IP, device, or location. One timestamp update
// per account/hour across devices using the approval snapshot precondition.
async function recordActivity(request,{auth,db,reject,requireApprovedRecord,now=Date.now}){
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
