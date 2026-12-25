'use strict';
const assert=require('node:assert/strict');
const {countPlans}=require('../functions-push/admin-plans');
const grants=new Map(),rows=new Map(),reads={pages:0,grants:0,stats:0,auth:0};
const now=Date.now();
for(let i=0;i<205;i++){const id='member-'+String(i).padStart(3,'0');rows.set(id,{enabled:true,...(i===204?{}:{email:id+'@example.test'})});}
rows.set('disabled',{enabled:false,email:'disabled@example.test'});
grants.set('member-001',{source:'billing',environment:'production',store:'ttc-beta',plan:'lifetime',revoked:false});
grants.set('member-002',{source:'billing',environment:'production',store:'google-play',plan:'monthly',funding:'paid',revoked:false,paidThroughMs:now+3600000});
const ref=path=>({path});
function query(after='',fields=[],limit=Infinity){return {where:()=>query(after,fields,limit),orderBy:()=>query(after,fields,limit),select:(...f)=>query(after,f,limit),limit:n=>query(after,fields,n),startAfter:id=>query(id,fields,limit),read:()=>{reads.pages++;const docs=[...rows].filter(([id,r])=>r.enabled&&id>after).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit).map(([id,r])=>({id,data:()=>Object.fromEntries(fields.filter(f=>Object.hasOwn(r,f)).map(f=>[f,r[f]]))}));return {size:docs.length,docs};}}}
const db={collection:name=>{assert.equal(name,'approvedUsers');return query()},doc:ref,runTransaction:async(cb,options)=>{assert.deepEqual(options,{readOnly:true});return cb({get:async r=>{if(r.read)return r.read();assert.equal(r.path,'billingStats/foundingLifetime');reads.stats++;return {data:()=>({sold:2})}},getAll:async(...refs)=>{reads.grants+=refs.length;return refs.reverse().map(r=>({ref:r,data:()=>grants.get(r.path.split('/').at(-1))}))}})}};
const auth={getUsers:async ids=>{reads.auth++;assert.deepEqual(ids,[{uid:'member-204'}]);return {users:[{uid:'member-204',email:'last@example.test'}]}}};
(async()=>{
 const result=await countPlans({db,documentId:()=> '__name__',auth},true);
 assert.deepEqual(reads,{pages:2,grants:205,stats:1,auth:1});
 assert.equal(result.membershipMembersVersion,1);assert.equal(result.membershipMembers.length,205);
 assert.equal(new Set(result.membershipMembers.map(m=>m.uid)).size,205);
 assert.deepEqual(result.membershipMembers.find(m=>m.uid==='member-204'),{uid:'member-204',email:'last@example.test',level:'free',funding:'free'});
 assert.deepEqual(result.membershipMembers.find(m=>m.uid==='member-001'),{uid:'member-001',email:'member-001@example.test',level:'lifetime',funding:'complimentary'});
 assert.deepEqual(result.membershipMembers.find(m=>m.uid==='member-002'),{uid:'member-002',email:'member-002@example.test',level:'monthly',funding:'paid'});
 for(const [level,groups] of Object.entries(result.levels))for(const [funding,count] of Object.entries(groups))assert.equal(result.membershipMembers.filter(m=>m.level===level&&m.funding===funding).length,count);
 assert.equal(result.foundingSold,2);assert(result.membershipMembers.every(m=>Object.keys(m).sort().join(',')==='email,funding,level,uid'));
 const counts=await countPlans({db,documentId:()=> '__name__',auth},false);assert.deepEqual(counts,{betaTester:0,free:203,monthly:1,annual:0,lifetime:1});assert.deepEqual(reads,{pages:4,grants:410,stats:1,auth:1});
 console.log('PASS same-snapshot membership roster and count reconciliation across 205 members, reverse grant responses, minimal fields, no extra Firestore reads, missing-email Auth fallback, legacy counts');
})().catch(e=>{console.error(e);process.exitCode=1});
