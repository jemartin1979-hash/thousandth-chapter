'use strict';
const DEFAULT_MESSAGE='Access is temporarily blocked for database maintenance. Please try again later.';
// This is public status text, not account data. Missing policy means maintenance is off.
const policyRef=db=>db.doc('appConfig/maintenance');
function policy(raw){return {enabled:raw?.enabled===true,message:typeof raw?.message==='string'&&raw.message.trim()?raw.message.trim().slice(0,500):DEFAULT_MESSAGE,revision:Number.isSafeInteger(raw?.revision)&&raw.revision>=0?raw.revision:0};}
const ownerSession=request=>request.auth?.uid==="8VwXmPywiwNV4Gnun34s3yBMP6U2"&&request.auth.token?.email_verified===true;
async function readMaintenance(db){return policy((await policyRef(db).get()).data());}
async function guardMaintenance(request,db,HttpsError){
 if(!request.auth||ownerSession(request))return;
 const state=await readMaintenance(db);
 if(state.enabled)throw new HttpsError('unavailable',state.message,{maintenance:true,message:state.message});
}
function guarded(db,HttpsError,handler){return async request=>{await guardMaintenance(request,typeof db==='function'?db():db,HttpsError);return handler(request)};}
async function writeMaintenance(db,data,fail,timestamp){
 if(!data||Object.keys(data).some(k=>!['enabled','message','revision'].includes(k))||typeof data.enabled!=='boolean'||typeof data.message!=='string'||data.message.length>500||!Number.isSafeInteger(data.revision)||data.revision<0)fail('invalid-argument','Invalid maintenance policy.');
 return db.runTransaction(async tx=>{
  const ref=policyRef(db),prior=policy((await tx.get(ref)).data());
  if(prior.revision!==data.revision)fail('aborted','Maintenance settings changed. Refresh and try again.');
  const next={enabled:data.enabled,message:data.message.trim()||DEFAULT_MESSAGE,revision:prior.revision+1};
  tx.set(ref,{...next,updatedAt:timestamp()});
  return next;
 });
}
module.exports={DEFAULT_MESSAGE,policy,readMaintenance,guardMaintenance,guarded,writeMaintenance};
