const assert=require('node:assert/strict');
const {nativeAccountSession}=require('../functions-account/native-account-session');
const now=1900000000000;
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
function fixture(){
 const records=new Map([['approvedUsers/reader',{enabled:true}]]),issued=[];
 const user={uid:'reader',email:'reader@example.com',emailVerified:true,disabled:false,tokensValidAfterTime:new Date(now-60000).toISOString(),providerData:[{providerId:'password'}]};
 const request={auth:{uid:'reader',token:{firebase:{sign_in_provider:'password'},auth_time:now/1000-20,email:'reader@example.com',email_verified:true}},data:{provider:'apple.com',purpose:'link'}};
 const db={doc:path=>({path}),runTransaction:async fn=>fn({get:async ref=>({data:()=>records.get(ref.path)}),set:(ref,value)=>records.set(ref.path,value)})};
 const deps={auth:{getUser:async uid=>{assert.equal(uid,'reader');return user},createCustomToken:async (...args)=>{issued.push(args);return 'short-lived-test-token'}},db,fail,project:()=> 'thousandth-chapter-dev',now:()=>now};
 return {records,issued,user,request,deps,call:()=>nativeAccountSession(request,deps)};
}
(async()=>{
 let f=fixture();assert.deepEqual(await f.call(),{uid:'reader',token:'short-lived-test-token'});assert.deepEqual(f.issued,[['reader']]);
 for(const edit of [
  f=>f.request.auth=null,
  f=>f.request.auth.token.firebase.sign_in_provider='custom',
  f=>f.request.auth.token.firebase.sign_in_provider='anonymous',
  f=>f.request.auth.token.firebase=undefined,
  f=>f.user.multiFactor={enrolledFactors:[{uid:'factor'}]},
  f=>f.request.auth.token.email_verified=false,
  f=>f.request.auth.token.email='different@example.com',
  f=>f.user.disabled=true,
  f=>f.user.emailVerified=false,
  f=>f.user.tokensValidAfterTime=new Date(now-5000).toISOString(),
  f=>f.request.auth.token.auth_time=now/1000-301,
  f=>f.request.auth.token.auth_time=now/1000+61,
  f=>f.request.auth.token.auth_time=undefined,
  f=>f.records.set('approvedUsers/reader',{enabled:false}),
  f=>f.records.set('approvedUsers/reader',{enabled:true,deleting:true}),
  f=>f.records.set('approvedUsers/reader',{enabled:true,deleting:'false'}),
  f=>f.records.delete('approvedUsers/reader'),
  f=>f.request.data.uid='someone-else',
  f=>f.request.data.provider='google.com',
  f=>f.request.data.purpose='delete',
  f=>f.request.data.removeProvider='password',
  f=>f.user.providerData.push({providerId:'apple.com'}),
  f=>f.deps.project=()=> 'thousandth-chapter',
 ]){
  f=fixture();edit(f);await assert.rejects(f.call());assert.equal(f.issued.length,0,'Invalid caller never receives a token');
 }
 f=fixture();for(let n=0;n<6;n++)await f.call();await assert.rejects(f.call(),{code:'resource-exhausted'});assert.equal(f.issued.length,6);
 f=fixture();f.user.providerData.push({providerId:'apple.com'});f.request.data={provider:'apple.com',purpose:'unlink',removeProvider:'password'};await f.call();
 for(const remove of ['apple.com','unknown.com','google.com',undefined]){f=fixture();f.user.providerData.push({providerId:'apple.com'});f.request.data={provider:'apple.com',purpose:'unlink',removeProvider:remove};await assert.rejects(f.call());assert.equal(f.issued.length,0)}
 console.log('PASS: native account session binds caller UID, rejects stale/revoked/unverified/suspended/unapproved sessions, invalid operations and rate-limit abuse');
})().catch(error=>{console.error(error);process.exitCode=1});
