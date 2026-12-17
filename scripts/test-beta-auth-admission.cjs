'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {enforceBetaAuthAdmission}=require('../functions-push/beta-auth-admission');
const {OWNER_UID}=require('../functions-push/beta-owner');
const email='reader@example.org', now=1800000000000;
const roster={email,approvedBy:OWNER_UID,status:'approved'};
const invite={email,createdBy:OWNER_UID,status:'pending',expiresAt:now+60000};
const event=(provider='password',data={})=>({eventType:'providers/cloud.auth/eventTypes/user.beforeCreate:'+provider,data:{uid:'new-tester',email,emailVerified:provider!=='password',...data}});
const fail=(code,message)=>{throw Object.assign(new Error(message),{code});};
function fixture({mode='invite',entry,legacy,breakRead}={}){
 const rows={'appConfig/registration':mode===null?undefined:{mode},['betaTesterRoster/'+email]:entry,['invitations/'+email]:legacy};
 const reads=[],reports=[];
 const db={doc:path=>({get:async()=>{reads.push(path);if(path===breakRead)throw Error('private backend error');return {data:()=>rows[path]};}})};
 return {reads,reports,check:(e=event())=>enforceBetaAuthAdmission(e,{db,fail,now:()=>now,report:r=>reports.push(r)})};
}
test('unapproved direct password, Google, Apple signup denied, open or invite',async()=>{
 for(const mode of ['open','invite',null])for(const provider of ['password','google.com','apple.com']){
  const f=fixture({mode});await assert.rejects(f.check(event(provider)),{code:'permission-denied'});
  assert.equal(f.reads.length,provider==='password'?3:0);assert.deepEqual(f.reports,['denied']);
 }
});
test('closed beta pauses new identities, even roster approved',async()=>{
 const f=fixture({mode:'closed',entry:roster});
 await assert.rejects(f.check(),{code:'permission-denied'});assert.equal(f.reads.length,1);
});
test('approved roster permits email/password verification only; case normalized',async()=>{
 const f=fixture({entry:roster});assert.equal(await f.check(event('password',{email:email.toUpperCase()})),undefined);
 assert.equal(f.reads.length,2);assert.deepEqual(f.reports,['allowed']);
 for(const provider of ['google.com','apple.com']){
  const denied=fixture({entry:roster});
  await assert.rejects(denied.check(event(provider,{email:email.toUpperCase(),emailVerified:true})),{code:'permission-denied'});
  assert.equal(denied.reads.length,0);
 }
});
test('legacy invite fallback requires owner, exact email, pending state, future numeric expiry',async()=>{
 const f=fixture({legacy:invite});await f.check();assert.equal(f.reads.length,3);
 for(const legacy of [{...invite,createdBy:'other'},{...invite,email:'other@example.org'},{...invite,status:'accepted'},{...invite,expiresAt:now},{...invite,expiresAt:String(now+60000)}]){
  await assert.rejects(fixture({legacy}).check(),{code:'permission-denied'});
 }
});
test('removed, claimed, malformed and nonowner roster entries cannot fall through',async()=>{
 for(const entry of [{...roster,status:'removed'},{...roster,status:'claimed'},{...roster,approvedBy:'other'},{...roster,email:'other@example.org'},{}]){
  const f=fixture({entry,legacy:invite});await assert.rejects(f.check(),{code:'permission-denied'});assert.equal(f.reads.length,2);
 }
});
test('unverified federation, unapproved Apple relay, no email, invalid path and unsupported provider rejected',async()=>{
 const bad=[event('google.com',{emailVerified:false}),event('apple.com',{emailVerified:false}),event('apple.com',{email:'new@privaterelay.appleid.com'}),event('password',{email:null}),event('password',{email:'x/y@example.org'}),event('anonymous'),event('phone'),event('custom'),event('password',{tenantId:'other'}),event('password',{disabled:true}),{...event(),eventType:'providers/cloud.auth/eventTypes/user.beforeSignIn:password'},{...event('google.com'),credential:{providerId:'apple.com'}}];
 for(const e of bad)await assert.rejects(fixture({entry:roster}).check(e),{code:'permission-denied'});
});
test('numbered Gmail names are not rejected by pattern; exact owner permission is decisive for password claim only',async()=>{
 for(const address of ['reader.example.12345@gmail.com']){
  const db={doc:path=>({get:async()=>({data:()=>path==='appConfig/registration'?{mode:'invite'}:path==='betaTesterRoster/'+address?{...roster,email:address}:undefined})})};
  await enforceBetaAuthAdmission(event('password',{email:address}),{db,fail});
  for(const provider of ['google.com','apple.com'])await assert.rejects(enforceBetaAuthAdmission(event(provider,{email:address}),{db,fail}),{code:'permission-denied'});
 }
});
test('backend read failure returns generic error and never authorizes',async()=>{
 const f=fixture({entry:roster,breakRead:'betaTesterRoster/'+email});
 await assert.rejects(f.check(),{code:'unavailable',message:'Account creation is temporarily unavailable. Try again later.'});
 assert.deepEqual(f.reports,['unavailable']);
});
test('malformed mode fails closed; missing config retains invite-only default',async()=>{
 const f=fixture({mode:'unknown',entry:roster});await assert.rejects(f.check(),{code:'permission-denied'});
 await fixture({mode:null,entry:roster}).check();
});
