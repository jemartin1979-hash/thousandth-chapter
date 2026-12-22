'use strict';
const assert=require('node:assert/strict');
const {relevant}=require('./access-revision');
const {stageInitialBetaLifetime}=require('./beta-lifetime');
const lifetime={plan:'lifetime',store:'ttc-beta',source:'billing',environment:'production',revoked:false,paidThroughMs:null};
const tester={...lifetime,membershipType:'betaTester'};
assert(relevant(tester,lifetime));
for(const file of ['./subscription-access','../functions/subscription-access']){
 const {resolveSubscriptionAccess:resolve}=require(file);
 assert.equal(resolve(tester).membershipType,'betaTester');
 const {membershipType,betaTester,...features}=resolve(tester);
 assert.equal(betaTester,true);
 assert.deepEqual(features,resolve(lifetime));
 for(const patch of [{store:'google-play'},{store:'app-store'},{revoked:true},{plan:'monthly'},{plan:'annual'},{source:'other'}]){
  assert(!resolve({...tester,...patch}).betaTester);
 }
}
(async()=>{
 const ownerPath=require.resolve('./beta-owner');
 const original=require.cache[ownerPath];
 require.cache[ownerPath]={exports:{OWNER_UID:'owner',OWNERS_EMAIL:()=>false}};
 const {memberPlan,setMemberPlan}=require('./admin-plans');
 if(original)require.cache[ownerPath]=original;else delete require.cache[ownerPath];
 const uid='fixture',email='reader@example.com';
 const member={id:uid,data:()=>({enabled:true,email})};
 const rows={grant:tester,receipt:{...tester,uid}};
 const mock={auth:{getUser:async()=>({uid,email,emailVerified:true})},fail:(_,message)=>{throw Error(message)},timestamp:()=>1,
  db:{doc:path=>path.startsWith('subscriptionEntitlements/')?'grant':path,collection:()=>({doc:()=> 'receipt',where:()=> 'all'}),
  runTransaction:fn=>fn({get:async ref=>ref==='all'?{docs:[{id:undefined}]}:rows[ref]?{data:()=>rows[ref]}:member,set:(key,row)=>rows[key]=row,create:()=>{}})}};
 for(const plan of ['lifetime','betaTester','free']){
  const {revision}=memberPlan(member,email,{data:()=>rows.grant},Date.now());
  await setMemberPlan(mock,{plan,uid,email,revision});
  assert.equal(memberPlan(member,email,{data:()=>rows.grant},Date.now()).plan,plan);
  assert.equal(rows.receipt.membershipType,rows.grant.membershipType);
 }
 const writes=[];
 const db={doc:x=>x,collection:()=>({doc:x=>x,where:()=>null})};
 const tx={get:async()=>({exists:false,docs:[]}),set:(ref,row)=>writes.push(row)};
 assert(await stageInitialBetaLifetime(tx,db,'fixture'));
 assert.equal(writes.length,2);
 assert(writes.every(x=>x.membershipType==='betaTester'));
 tx.get=async()=>({exists:true,docs:[]});
 assert.equal(await stageInitialBetaLifetime(tx,db,'fixture'),false);
 assert.equal(writes.length,2);
 console.log('PASS explicit beta plans, premium parity, revision and grant safeguards');
})();