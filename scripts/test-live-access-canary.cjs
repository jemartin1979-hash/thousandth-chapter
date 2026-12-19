'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createRequire}=require('node:module');
const {resolve}=require('node:path');
const requirePush=createRequire(resolve(__dirname,'../functions-push/package.json'));
const {initializeApp}=requirePush('firebase-admin/app');
const {getFirestore}=requirePush('firebase-admin/firestore');
const {getAuth}=requirePush('firebase-admin/auth');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 assert.equal(process.env.TTC_BUILD105_LIVE_CANARY,'approved-synthetic-only');
 initializeApp({projectId:'thousandth-chapter-dev'});
 const db=getFirestore();
 const uid='ttc-build105-canary-'+randomUUID();
 const ref=db.doc('approvedUsers/'+uid),ent=db.doc('subscriptionEntitlements/'+uid);
 let madeApproval=false,madeEntitlement=false;
 async function revision(prior){
  for(let i=0;i<30;i++){
   const row=(await ref.get()).data();
   assert(row?.enabled===true&&row.qaCanary==='ttc-build105');
   const value=row.accessRevisionV1;
   if(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&value!==prior)return value;
   await sleep(4000);
  }
  throw Error('Canary event did not deliver its own opaque access revision');
 }
 try{
  // Never create Auth users, email recipients or grants for any existing account.
  try{await getAuth().getUser(uid);throw Error('Synthetic ID collides with Auth account')}
  catch(e){if(e.code!=='auth/user-not-found')throw e}
  assert(!(await ref.get()).exists&&!(await ent.get()).exists);
  await ref.create({enabled:true,qaCanary:'ttc-build105'});madeApproval=true;
  await ent.create({plan:'lifetime',source:'qa-only',revoked:false});madeEntitlement=true;
  const enabled=await revision(null);
  await ent.update({revoked:true});
  const revoked=await revision(enabled);
  assert.notEqual(revoked,enabled);
  await ref.update({enabled:false});
  await ent.delete();madeEntitlement=false;
  await sleep(8000);
  assert.equal((await ref.get()).data().accessRevisionV1,revoked);
  console.log('PASS live synthetic lifetime grant/revocation, opaque revision and disabled account no-op');
 }finally{
  // Disable and remove only records that this run created; there is no real account.
  if(madeApproval)await ref.update({enabled:false}).catch(()=>{});
  if(madeEntitlement)await ent.delete();
  if(madeApproval)await ref.delete();
  assert(!(await ref.get()).exists&&!(await ent.get()).exists,'Synthetic cleanup did not complete');
  console.log('Synthetic canary cleaned up; no actual user or email was created or changed.');
 }
})().catch(e=>{console.error('Live access canary failed:',e.code||e.name);process.exitCode=1});
