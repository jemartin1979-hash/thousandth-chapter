const {test}=require("node:test");
const assert=require("node:assert/strict");
const {requireApprovedSession,withLiveIdentity,activeApproval}=require("./live-session");
const fs=require("node:fs"),path=require("node:path");
const epoch=1760000000;
const authentic={uid:"fixture",token:{email:"tester@example.invalid",email_verified:true,auth_time:epoch}};
function fixture({disabled=false,emailVerified=true,email="tester@example.invalid",validAfter=epoch-10,enabled=true,deleting,exists=true,missing=false}={}){
 let reads=0,lookups=0;
 const opts={auth:{getUser:async uid=>{lookups++;assert.equal(uid,"fixture");if(missing)throw Object.assign(Error("missing"),{code:"auth/user-not-found"});return {disabled,emailVerified,email,tokensValidAfterTime:new Date(validAfter*1000).toISOString()}}},
 db:{doc:key=>({get:async()=>{reads++;assert.equal(key,"approvedUsers/fixture");return {exists,data:()=>exists?{enabled,...(deleting===undefined?{}:{deleting})}:undefined}}})},
 reject:(code,message,details)=>{throw Object.assign(Error(message),{code,details})}};
 return {opts,reads:()=>reads,lookups:()=>lookups};
}
test("approved current verified session makes one grant lookup",async()=>{
 const f=fixture();assert.equal(await requireApprovedSession({auth:authentic},f.opts),"fixture");assert.equal(f.reads(),1);assert.equal(f.lookups(),1);
});
test("revoked, disabled, stale identity, missing, and unverified accounts do not receive a plan",async()=>{
 for(const overrides of [{disabled:true},{emailVerified:false},{email:"other@example.invalid"},{validAfter:epoch+1},{missing:true},{enabled:false},{deleting:true},{deleting:null},{deleting:'false'},{exists:false}]){
  const f=fixture(overrides);
  await assert.rejects(requireApprovedSession({auth:authentic},f.opts),e=>e.code==="permission-denied"&&e.details.sessionDenied===true);
  assert(f.reads()<=1);
 }
 for(const auth of [null,{...authentic,token:{...authentic.token,email_verified:false}},{...authentic,token:{...authentic.token,auth_time:"1760000000"}}]){
  const f=fixture();await assert.rejects(requireApprovedSession({auth},f.opts),{code:"permission-denied"});assert.equal(f.reads(),0);
 }
});

test("live identity gate never runs the protected handler for a revoked or disabled session",async()=>{
 for(const overrides of [{disabled:true},{validAfter:epoch+1},{email:"other@example.invalid"},{missing:true}]){
  const f=fixture(overrides);let invoked=0;
  await assert.rejects(withLiveIdentity({auth:authentic},f.opts,()=>{invoked++}),{code:"permission-denied"});
  assert.equal(invoked,0);assert.equal(f.reads(),0);
 }
 const f=fixture();const request={auth:authentic,data:{action:"fixture"}};
 assert.equal(await withLiveIdentity(request,f.opts,r=>{assert.equal(r,request);return "allowed"}),"allowed");
 assert.equal(f.lookups(),1);assert.equal(f.reads(),0);
});
test("matching approval predicate is identical in the two isolated packages",()=>{
 assert.equal(fs.readFileSync(path.join(__dirname,"live-session.js"),"utf8"),fs.readFileSync(path.join(__dirname,"../functions-push/live-session.js"),"utf8"));
 for(const grant of [null,{}, {enabled:false},{enabled:true,deleting:true},{enabled:true,deleting:null},{enabled:true,deleting:"false"}])assert.equal(activeApproval(grant),false);
 for(const grant of [{enabled:true},{enabled:true,deleting:false}])assert.equal(activeApproval(grant),true);
});
