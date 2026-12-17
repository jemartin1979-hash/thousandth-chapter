'use strict';
// QA only. Never print credentials, account emails, or a raw HTTP response.
const {execFileSync}=require('node:child_process');
const {randomUUID,randomBytes}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {OWNER_UID}=require('./beta-owner');
const PROJECT='thousandth-chapter';
const NUMBER='117940933133';
const REGION='us-central1';
const FUNC='beforeBetaAuthAccountCreated';
const DENY='Account creation is restricted during the TTC beta. Contact TTC support.';
function requireOk(ok,label){if(!ok)throw new Error(label)}
function gcloud(args){return execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()}
async function identityConfig(){
  const token=gcloud(['auth','print-access-token']);
  const r=await fetch('https://identitytoolkit.googleapis.com/admin/v2/projects/'+PROJECT+'/config',{
    headers:{Authorization:'Bearer '+token,'x-goog-user-project':PROJECT},signal:AbortSignal.timeout(15000)});
  requireOk(r.ok,'QA Identity config HTTP '+r.status);
  const data=await r.json();
  requireOk(data.name==='projects/'+NUMBER+'/config'||data.name==='projects/'+PROJECT+'/config','Unexpected Identity config resource');
  return data;
}
function deployedFunction(){
  return JSON.parse(gcloud(['functions','describe',FUNC,'--gen2','--region='+REGION,'--project='+PROJECT,'--format=json']));
}
function verifyHook(config,fn){
  requireOk(fn.name==='projects/'+PROJECT+'/locations/'+REGION+'/functions/'+FUNC&&fn.state==='ACTIVE','QA function is not ACTIVE');
  requireOk(fn.serviceConfig?.serviceAccountEmail==='ttc-qa-099-runtime@'+PROJECT+'.iam.gserviceaccount.com','Unexpected function runtime identity');
  const triggers=config.blockingFunctions?.triggers||{};
  const uri=triggers.beforeCreate?.functionUri;
  const cloudFunctionUri='https://'+REGION+'-'+PROJECT+'.cloudfunctions.net/'+FUNC;
  requireOk(!triggers.beforeSignIn&&uri&&(uri===fn.serviceConfig?.uri||uri===cloudFunctionUri||uri===fn.url),'QA creation-only hook URI not verified');
}
async function main(){
  requireOk(process.env.GOOGLE_CLOUD_PROJECT===PROJECT&&process.env.GCLOUD_PROJECT===PROJECT,'Explicit QA project environment required');
  requireOk(!process.env.FIRESTORE_EMULATOR_HOST&&!process.env.FIREBASE_AUTH_EMULATOR_HOST,'Cloud test must not use an emulator');
  requireOk(gcloud(['projects','describe',PROJECT,'--format=value(projectNumber)'])===NUMBER,'Wrong project number');
  const config=await identityConfig();
  requireOk(config.signIn?.email?.enabled===true,'QA email/password provider must be enabled');
  requireOk(!config.client?.permissions?.disabledUserSignup,'QA account creation is disabled');
  if(process.argv[2]==='preflight'){
    const triggers=config.blockingFunctions?.triggers||{};
    requireOk(!triggers.beforeSignIn,'Existing beforeSignIn hook; refusing to replace');
    if(triggers.beforeCreate)verifyHook(config,deployedFunction());
    console.log('QA project and existing hook configuration verified');
    return;
  }

  if(process.argv[2]==='register'){
    const fn=deployedFunction();
    requireOk(fn.name==='projects/'+PROJECT+'/locations/'+REGION+'/functions/'+FUNC&&fn.state==='ACTIVE','QA function is not ACTIVE');
    requireOk(fn.serviceConfig?.serviceAccountEmail==='ttc-qa-099-runtime@'+PROJECT+'.iam.gserviceaccount.com','Unexpected function runtime identity');
    const triggers=config.blockingFunctions?.triggers||{};
    requireOk(!triggers.beforeSignIn,'Existing beforeSignIn hook; refusing to change it');
    // Gen2 Firebase SDK validates the Identity Platform JWT audience against
    // run.app, not the legacy cloudfunctions.net URL. Correct only our exact
    // existing QA hook, and never alter an unrelated trigger.
    const uri=fn.serviceConfig?.uri;
    const parsed=new URL(uri);
    requireOk(parsed.protocol==='https:'&&parsed.hostname.endsWith('.run.app')&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash,'Expected exact Gen2 Cloud Run service URI');
    if(triggers.beforeCreate){
      verifyHook(config,fn);
      if(triggers.beforeCreate.functionUri===uri){console.log('Existing exact Gen2 QA creation hook verified');return}
      requireOk(triggers.beforeCreate.functionUri==='https://'+REGION+'-'+PROJECT+'.cloudfunctions.net/'+FUNC,'Refusing to modify an unknown QA registration');
    }
    requireOk(Object.keys(triggers).every(k=>k==='beforeCreate'),'Unexpected existing QA triggers');
    // The Firebase blocking SDK validates Identity Platform signed tokens.
    // Confirm the deployed endpoint does not accept a fabricated request.
    const probe=await fetch(uri,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:{}}),signal:AbortSignal.timeout(15000)});
    requireOk([400,401,403].includes(probe.status),'QA unauthenticated hook probe was not rejected');
    const token=gcloud(['auth','print-access-token']);
    const url='https://identitytoolkit.googleapis.com/admin/v2/projects/'+PROJECT+'/config?updateMask=blockingFunctions.triggers';
    const response=await fetch(url,{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','x-goog-user-project':PROJECT},
      body:JSON.stringify({blockingFunctions:{triggers:{beforeCreate:{functionUri:uri}}}}),signal:AbortSignal.timeout(20000)});
    requireOk(response.ok,'QA hook registration HTTP '+response.status);
    const verified=await identityConfig();
    verifyHook(verified,fn);
    requireOk(verified.blockingFunctions?.triggers?.beforeCreate?.functionUri===uri,'Gen2 hook URI was not confirmed');
    console.log('QA-only Gen2 beforeCreate hook registered with its exact Cloud Run URI; existing beforeSignIn unchanged');
    return;
  }
  requireOk(process.argv[2]==='smoke','Specify preflight, register, or smoke');
  verifyHook(config,deployedFunction());
  const key=config.client?.apiKey;
  requireOk(typeof key==='string'&&key.length>20,'QA Identity client API key unavailable');
  const app=initializeApp({projectId:PROJECT,credential:applicationDefault()});
  const auth=getAuth(app),db=getFirestore(app);
  const existing=(await db.doc('appConfig/registration').get()).data();
  requireOk(!existing||['invite','open'].includes(existing.mode),'QA registration setting prevents synthetic test; no changes made');
  const prefix='ttc-qa-099-'+randomUUID();
  const approved=prefix+'-approved@example.invalid',denied=prefix+'-denied@example.invalid';
  const password=randomBytes(32).toString('base64url')+'Aa1!';
  const roster=db.doc('betaTesterRoster/'+approved);
  async function findUser(email){
    try{return await auth.getUserByEmail(email)}catch(e){if(e.code==='auth/user-not-found')return null;throw new Error('QA user lookup failed')}
  }
  async function call(endpoint,email){
    const start=performance.now();
    const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+endpoint+'?key='+encodeURIComponent(key),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email,password,returnSecureToken:true}),signal:AbortSignal.timeout(15000)});
    const result=await r.json();
    return {ok:r.ok,status:r.status,hasToken:typeof result.idToken==='string'&&result.idToken.length>0,
      hasDenial:typeof result.error?.message==='string'&&result.error.message.includes(DENY),
      hasUnavailable:typeof result.error?.message==='string'&&result.error.message.includes('Account creation is temporarily unavailable. Try again later.'),
      errorClass:typeof result.error?.message==='string' ? (
       /BLOCKING_FUNCTION_ERROR_RESPONSE|BLOCKING_FUNCTION/.test(result.error.message)?'blocking-function':
       /API_KEY|INVALID_API_KEY/.test(result.error.message)?'api-key':
       /OPERATION_NOT_ALLOWED|ADMIN_ONLY_OPERATION/.test(result.error.message)?'provider-config':
       /DEADLINE_EXCEEDED|TIMEOUT/.test(result.error.message)?'timeout':'other'
      ):'none',ms:Math.round(performance.now()-start)};
  }
  requireOk(!(await roster.get()).exists&&!(await db.doc('betaTesterRoster/'+denied).get()).exists&&!(await db.doc('invitations/'+denied).get()).exists,'Synthetic fixture collision');
  requireOk(!(await findUser(approved))&&!(await findUser(denied)),'Synthetic identity collision');
  let seeded=false,attempted=false;
  try{
    await roster.create({email:approved,status:'approved',approvedBy:OWNER_UID});
    seeded=true;
    attempted=true;
    const a=await call('signUp',approved);
    console.log('Approved password response status='+a.status+'; category='+a.errorClass+'; admission backend unavailable='+a.hasUnavailable+'; elapsedMs='+a.ms);
    requireOk(a.ok&&a.hasToken,'Approved password signup failed (HTTP '+a.status+')');
    requireOk(!!await findUser(approved),'Approved signup identity not persisted');
    requireOk(a.ms<=7000,'Approved signup exceeded conservative 7-second wall-time threshold');
    console.log('PASS: real approved password signup; '+a.ms+' ms');
    const d=await call('signUp',denied);
    requireOk(!d.ok&&d.hasDenial,'Unapproved signup did not return exact admission denial (HTTP '+d.status+')');
    requireOk(!(await findUser(denied)),'Unapproved signup identity persisted');
    requireOk(d.ms<=7000,'Denied signup exceeded conservative 7-second wall-time threshold');
    console.log('PASS: real unapproved signup denied; '+d.ms+' ms');
    const s=await call('signInWithPassword',approved);
    requireOk(s.ok&&s.hasToken,'Existing password sign-in failed (HTTP '+s.status+')');
    console.log('PASS: existing password sign-in; '+s.ms+' ms');
  }finally{
    // Only remove fixtures proven absent before this run. Never enumerate/delete existing users.
    let clean=true;
    if(attempted)for(const email of [approved,denied]){
      try{const u=await findUser(email);if(u)await auth.deleteUser(u.uid)}catch{clean=false}
    }
    if(seeded){try{await roster.delete()}catch{clean=false}}
    requireOk(clean,'QA fixture cleanup failed; inspect isolated QA project');
    console.log('Synthetic fixture cleanup complete');
  }
  console.log('PASSWORD GATE PASS. Google/Apple creation and linked sign-in are NOT validated by this test.');
}
main().catch(e=>{console.error('QA smoke test failed:',e.message?.startsWith('QA ')||e.message?.startsWith('Approved ')||e.message?.startsWith('Denied ')||e.message?.startsWith('Unapproved ')||e.message?.startsWith('Existing ') ? e.message : 'See guarded test checks; no raw error or credentials logged.');process.exitCode=1;});
