'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const ISSUER='https://token.actions.githubusercontent.com';
const AUDIENCE='https://us-central1-thousandth-chapter-dev.cloudfunctions.net/githubLibraryAlertTimer/build105-canary';
const REPO='jemartin1979-hash/thousandth-chapter', REF='refs/heads/backend-release';
const WORKFLOW=REPO+'/.github/workflows/firebase-functions.yml@'+REF;
const SUBJECTS=new Set(['repo:'+REPO+':ref:'+REF,'repo:jemartin1979-hash@363984871/thousandth-chapter@1482301396:ref:'+REF]);
async function makeVerifier(expected, resolver){
 const {createRemoteJWKSet,jwtVerify}=await import('jose');
 const keys=resolver||createRemoteJWKSet(new URL(ISSUER+'/.well-known/jwks'));
 return async token=>{
  const {payload:p}=await jwtVerify(token,keys,{issuer:ISSUER,audience:AUDIENCE,algorithms:['RS256'],maxTokenAge:'5 minutes',clockTolerance:5,requiredClaims:['sub','iat','exp','nbf']});
  if(p.aud!==AUDIENCE||!SUBJECTS.has(p.sub)||p.repository!==REPO||p.repository_id!=='1482301396'||p.repository_owner_id!=='363984871'||p.ref!==REF||p.ref_type!=='branch'||p.event_name!=='push'||p.workflow_ref!==WORKFLOW||(p.job_workflow_ref!==undefined&&p.job_workflow_ref!==WORKFLOW)||p.sha!==expected.sha||String(p.run_id)!==expected.runId||String(p.run_attempt)!==expected.attempt)
   throw Error('Unexpected one-run canary identity');
  return true;
 };
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function canaryIdentity(expected){
 const tag=createHash('sha256').update(expected.sha+':'+expected.runId+':'+expected.attempt).digest('hex');
 return {tag,uid:'ttc-build105-canary-'+tag.slice(0,48)};
}
async function assertNotAuthUser(auth,uid){
 try{await auth.getUser(uid);throw Error('Synthetic UID matches existing account')}
 catch(error){if(error.code!=='auth/user-not-found')throw error}
}
async function cleanupCanary({db,auth,expected}){
 const {tag,uid}=canaryIdentity(expected);
 await assertNotAuthUser(auth,uid);
 const ref=db.doc('approvedUsers/'+uid),ent=db.doc('subscriptionEntitlements/'+uid);
 const [a,e]=await Promise.all([ref.get(),ent.get()]);
 assert(!a.exists||a.data()?.qaCanary===tag,'Unexpected synthetic approval marker');
 assert(!e.exists||e.data()?.qaCanary===tag,'Unexpected synthetic entitlement marker');
 if(a.exists)await ref.update({enabled:false});
 if(e.exists)await ent.delete();
 if(a.exists)await ref.delete();
 assert(!(await ref.get()).exists&&!(await ent.get()).exists,'Synthetic cleanup not confirmed');
}
async function runCanary({db,auth,expected,sleep=wait}){
 const {tag,uid}=canaryIdentity(expected);
 const ref=db.doc('approvedUsers/'+uid), entitlement=db.doc('subscriptionEntitlements/'+uid);
 let madeApproval=false,madeEntitlement=false;
 async function revision(prior){
  for(let i=0;i<19;i++){
   const row=(await ref.get()).data();
   assert(row?.enabled===true&&row.qaCanary===tag);
   const value=row.accessRevisionV1;
   if(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&value!==prior)return value;
   await sleep(4000);
  }
  throw Error('No verified access revision from live event');
 }
 try{
  await assertNotAuthUser(auth,uid);
  assert(!(await ref.get()).exists&&!(await entitlement.get()).exists,'Synthetic records must not already exist');
  await ref.create({enabled:true,qaCanary:tag});madeApproval=true;
  await entitlement.create({plan:'lifetime',source:'qa-only',revoked:false,qaCanary:tag});madeEntitlement=true;
  const first=await revision(null);
  await entitlement.update({revoked:true});
  const revoked=await revision(first);
  assert.notEqual(first,revoked);
  // A disabled approval must not be revived by another entitlement mutation.
  await ref.update({enabled:false});
  await entitlement.delete();madeEntitlement=false;
  await sleep(12000);
  const disabled=(await ref.get()).data();
  assert.equal(disabled.enabled,false);assert.equal(disabled.accessRevisionV1,revoked);
  console.info('Build 105 synthetic live lifetime signal grant, revoke and disabled-approval protection PASS.');
 } finally {
  // Touch only records successfully created by this invocation. The tag guards
  // against any unexpected change; never accept an account ID from a request.
  if(madeApproval){
   const row=(await ref.get()).data();
   assert(row?.qaCanary===tag,'Unexpected synthetic approval marker');
   await ref.update({enabled:false});
  }
  if(madeEntitlement){
   const row=(await entitlement.get()).data();
   assert(row?.qaCanary===tag,'Unexpected synthetic entitlement marker');
   await entitlement.delete();
  }
  if(madeApproval)await ref.delete();
  assert(!(await ref.get()).exists&&!(await entitlement.get()).exists,'Synthetic cleanup not confirmed');
  console.info('Build 105 synthetic records absent after canary.');
 }
}
function wrapCanary(normal,{getDb,getAuth,project,expected,authenticate,run=runCanary,cleanup=cleanupCanary}){
 let verifier;
 return async(req,res)=>{
  const action=req.get('x-ttc-build105-canary');
  if(action!=='one-run'&&action!=='cleanup')return normal(req,res);
  if(req.method!=='POST'||Object.keys(req.query||{}).length||req.rawBody?.length||Number(req.get('content-length'))>0)return res.status(400).end();
  const header=req.get('authorization');
  const m=typeof header==='string'&&header.length<16384&&/^Bearer ([A-Za-z0-9_.-]+)$/.exec(header);
  if(!m)return res.status(401).end();
  try{
   verifier ||= authenticate||await makeVerifier(expected);
   if(!await verifier(m[1]))return res.status(401).end();
  }catch{return res.status(401).end()}
  if(project()!=='thousandth-chapter-dev')return res.status(403).end();
  try{await (action==='cleanup'?cleanup:run)({db:getDb(),auth:getAuth(),expected});return res.status(204).end()}
  catch(e){console.error('Build 105 synthetic canary failed:',String(e.code||e.name));return res.status(503).end()}
 };
}
module.exports={AUDIENCE,makeVerifier,runCanary,cleanupCanary,wrapCanary};
