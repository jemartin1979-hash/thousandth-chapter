'use strict';
const assert=require('node:assert/strict');
const {audit,ruleAllows}=require('./verify-current-beta-access.cjs');
const now=Date.parse('2026-12-16T15:00:00Z'),ownerUid='owner',ownerEmail=email=>email==='owner@example.test';
const lifetime={environment:'production',store:'ttc-beta',source:'billing',plan:'lifetime',paidThroughMs:null,revoked:false,recurringStore:null};
const monthly={...lifetime,ownerAssigned:true,plan:'monthly',paidThroughMs:now+100000};
const annual={...monthly,plan:'annual',paidThroughMs:now+300000};
const down={...lifetime,ownerAssigned:true,revoked:true,freeSinceMs:now-2000};
function fixture(policy,alter=()=>{}){
 const accounts=['owner','free','old','monthly','annual','lifetime','new'];
 const grants={owner:{...lifetime},old:{...down},monthly:{...monthly},annual:{...annual},lifetime:{...lifetime}};
 const receipt=(uid,g)=>({...g,uid,checkedAt:now-500});
 const rows=Object.fromEntries(Object.entries(grants).map(([uid,g])=>[uid,[receipt(uid,g)]]));
 const users=Object.fromEntries(accounts.map(uid=>[uid,{uid,email:uid+'@example.test',emailVerified:true,disabled:false}]));
 alter({accounts,grants,rows,users});
 const snap=(id,data)=>({id,data:()=>data});
 const list=docs=>({size:docs.length,docs});
 let reads=0;
 const db={doc:path=>({path}),collection:path=>{
  const q={path,where:(field,op,value)=>{q.value=value;return q},select:()=>q,limit:()=>q};
  return q;
 },runTransaction:async(fn,options)=>{assert.equal(options.readOnly,true);
  return fn({get:async q=>{reads++;if(q.path==='appConfig/maintenance')return snap('maintenance',policy);
   if(q.path==='approvedUsers')return list(accounts.map(uid=>snap(uid,{enabled:true,email:uid+'@example.test'})));
   if(q.path==='billingPurchases')return list((rows[q.value]||[]).map((row,i)=>snap(String(i),row)));
   if(q.path.startsWith('subscriptionEntitlements/'))return snap(q.path.slice(25),grants[q.path.split('/').at(-1)]);
   throw Error('Unexpected read '+q.path);
  }});
 }};
 return {db,auth:{getUser:async uid=>users[uid]},reads:()=>reads};
}
const run=(f,opts={})=>audit(f.db,f.auth,{ownerUid,ownerEmail,now,...opts});
(async()=>{
 const normal=fixture(undefined);assert.deepEqual(await run(normal),{approved:7,owner:1,free:3,monthly:1,annual:1,lifetime:2,cloud:4,verifiedReceipts:5});
 assert.equal(ruleAllows(down,now),false);
 await assert.rejects(run(fixture({enabled:true})),/Maintenance must remain off/);
 assert.equal((await run(fixture({enabled:true}),{requireOff:false})).owner,1);
 await assert.rejects(run(fixture(undefined,({rows})=>{rows.monthly[0].plan='annual'})),/receipt do not match/);
 await assert.rejects(run(fixture(undefined,({users})=>{users.owner.emailVerified=false})),/identity/);
 await assert.rejects(run(fixture(undefined,({grants,rows})=>{delete grants.owner;delete rows.owner})),/Owner cloud/);
 await assert.rejects(run(fixture(undefined,({rows})=>{rows.free=[{...lifetime,uid:'free',checkedAt:now}]})),/Active receipt lacks/);
 console.log('Current approved cohort audit PASS: seven accounts, retained Free and new Free, paid plans, owner, maintenance default, mismatched receipt, missing entitlement and no writes.');
})().catch(e=>{console.error(e);process.exitCode=1});
