const {test}=require("node:test");
const assert=require("node:assert/strict");
const {requireApprovedSession}=require("./live-session");
const epoch=1760000000;
const authentic={uid:"fixture",token:{email:"tester@example.invalid",email_verified:true,auth_time:epoch}};
function fixture({disabled=false,emailVerified=true,email="tester@example.invalid",validAfter=epoch-10,enabled=true,exists=true,missing=false}={}){
 let reads=0,lookups=0;
 const opts={auth:{getUser:async uid=>{lookups++;assert.equal(uid,"fixture");if(missing)throw Object.assign(Error("missing"),{code:"auth/user-not-found"});return {disabled,emailVerified,email,tokensValidAfterTime:new Date(validAfter*1000).toISOString()}}},
 db:{doc:key=>({get:async()=>{reads++;assert.equal(key,"approvedUsers/fixture");return {exists,data:()=>exists?{enabled}:undefined}}})},
 reject:(code,message,details)=>{throw Object.assign(Error(message),{code,details})}};
 return {opts,reads:()=>reads,lookups:()=>lookups};
}
test("approved current verified session makes one grant lookup",async()=>{
 const f=fixture();assert.equal(await requireApprovedSession({auth:authentic},f.opts),"fixture");assert.equal(f.reads(),1);assert.equal(f.lookups(),1);
});
test("revoked, disabled, stale identity, missing, and unverified accounts do not receive a plan",async()=>{
 for(const overrides of [{disabled:true},{emailVerified:false},{email:"other@example.invalid"},{validAfter:epoch+1},{missing:true},{enabled:false},{exists:false}]){
  const f=fixture(overrides);
  await assert.rejects(requireApprovedSession({auth:authentic},f.opts),e=>e.code==="permission-denied"&&e.details.sessionDenied===true);
  assert(f.reads()<=1);
 }
 for(const auth of [null,{...authentic,token:{...authentic.token,email_verified:false}},{...authentic,token:{...authentic.token,auth_time:"1760000000"}}]){
  const f=fixture();await assert.rejects(requireApprovedSession({auth},f.opts),{code:"permission-denied"});assert.equal(f.reads(),0);
 }
});
