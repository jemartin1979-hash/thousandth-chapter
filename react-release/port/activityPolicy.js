// Client request scheduling only. The server remains authoritative for every
// read/write and every connected-library operation.
const SIX_HOURS=6*60*60*1000;
const VERIFIED_RECHECK=15*60*1000;
function verifiedPersonalWrite({verified,plan,mode,emailVerified,purpose}){
 return purpose==="own-write"&&verified===true&&plan?.sessionVerified===1&&mode==="premium"&&emailVerified===true;
}
function activityRecheck({active,synced,plan,lastChecked,signalReady=false,signalMismatch=false,now=Date.now()}){
 if(!active)return false;
 if(!synced)return true;
 if(signalMismatch||Number.isSafeInteger(plan?.paidThroughMs)&&plan.paidThroughMs<=now)return true;
 // When both the server signal capability and a confirmed listener are
 // available, no routine membership recheck is necessary (including lifetime).
 // Keep the existing 15-minute, interaction-only fallback for old servers or a
 // broken listener. Real cloud operations still authorize on the server.
 if(signalReady&&plan?.accessSignalV1===1)return false;
 return !Number.isFinite(lastChecked)||now<lastChecked||now-lastChecked>=VERIFIED_RECHECK;
}
function scheduledSharedVersion({previous,latest,now=Date.now(),cached,urgent=false}){
 // A grant epoch is an authorization boundary, never a content-cache TTL.
 if(!Array.isArray(latest)||latest.length!==2)return null;
 if(!urgent&&cached&&previous&&previous.version[0]===latest[0]&&
  now>=previous.checkedAt&&now-previous.checkedAt<SIX_HOURS)return previous.version;
 return latest;
}
// Local interaction bus: no timer, network, private payload, or cross-account
// event delivery. Used to renew expired shared leases only on actual activity.
const interactionListeners=new WeakMap();
function subscribeInteraction(account,receive){
 if(!account||typeof account!=="object")return ()=>{};
 let listeners=interactionListeners.get(account);
 if(!listeners){listeners=new Set();interactionListeners.set(account,listeners)}
 listeners.add(receive);
 return ()=>{listeners.delete(receive);if(listeners.size===0)interactionListeners.delete(account)};
}
function publishInteraction(account){
 for(const receive of interactionListeners.get(account)||[])receive();
}
module.exports={subscribeInteraction,publishInteraction,SIX_HOURS,VERIFIED_RECHECK,verifiedPersonalWrite,activityRecheck,scheduledSharedVersion};
