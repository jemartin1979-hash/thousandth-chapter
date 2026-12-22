'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ledger,selectGrant}=require('./ledger');
const {accountToken,appId,verifyPlay,verifyApple}=require('./stores');
const {countPlans,memberPlan}=require('../functions-push/admin-plans');
const now=Date.now();
const purchase={source:'billing',plan:'lifetime',revoked:false,environment:'production',paidThroughMs:null,store:'app-store',funding:'paid'};
const grant={...purchase,store:'ttc-beta',funding:undefined};
const reportRow=raw=>memberPlan({id:'fixture',data:()=>({enabled:true})},'fixture@example.invalid',{data:()=>raw},now);
test('owner grants, purchases, sandbox, unknown records and expired access remain distinct',async()=>{
 const rows=[null,grant,{...grant,membershipType:'betaTester'},purchase,{...purchase,lifetimeOffer:'founding'},
  {...purchase,environment:'sandbox'},{...purchase,funding:undefined},{...purchase,revoked:true},
  {...purchase,plan:'annual',paidThroughMs:now-1},{...purchase,plan:'monthly',paidThroughMs:now+600000},
  {...grant,plan:'annual',ownerAssigned:true,paidThroughMs:now+600000}];
 assert.equal(reportRow(rows[2]).plan,'betaTester');
 assert.equal(reportRow(rows[3]).revision,null);
 assert.equal(reportRow(rows[6]).funding,'review');
 assert.equal(reportRow(rows[10]).funding,'complimentary');
 assert.equal(selectGrant([rows[2]],now).membershipType,'betaTester');
 const q={where:()=>q,orderBy:()=>q,select:()=>q,limit:()=>q,startAfter:()=>({next:true})};
 const all=rows.concat(Array(200).fill(null));
 let batches=0;
 const tx={get:async ref=>{if(ref==='billingStats/foundingLifetime')return {data:()=>({sold:7})};
 const docs=all.map((_,i)=>({id:String(i)})).slice(ref.next?200:0,ref.next?400:200);
 return {docs,size:docs.length}},
 getAll:async(...refs)=>{batches++;return refs.map(ref=>({data:()=>all[Number(ref.split('/')[1])]}))}};
 const db={runTransaction:(fn,opts)=>{assert(opts.readOnly);return fn(tx)},collection:()=>q,doc:v=>v};
 const result=await countPlans({db,documentId:()=>0},true);
 assert.equal(batches,2);assert.equal(result.foundingSold,7);
 const {levels:l}=result;
 assert.deepEqual([l.free.free,l.betaTester.complimentary,l.lifetime.complimentary,l.lifetime.paid,l.founding.paid,l.monthly.paid,l.annual.complimentary,l.sandbox.review,l.lifetime.review],[203,1,1,1,1,1,1,1,1]);
 assert.equal(JSON.stringify(result).includes('fixture'),false);
});
test('last founding slot, restores, sandbox, zero price and charge reversal',async()=>{
 const records=new Map([['billingStats/foundingLifetime',{sold:499}]]);
 const ref=path=>({path,id:path.split('/').at(-1)});
 const db={doc:ref,collection:name=>({doc:id=>ref(name+'/'+id),where:(_k,_op,uid)=>({uid})}),
 async runTransaction(fn){const staged=new Map();
 const result=await fn({get:async r=>{
  if(r.uid)return {docs:[...records].filter(([p,v])=>p.startsWith('billingPurchases/')&&v.uid===r.uid).map(([p,v])=>({id:ref(p).id,data:()=>v}))};
  const v=r.path.startsWith('approvedUsers/')?{enabled:true}:records.get(r.path);
  return {exists:!!v,data:()=>v};
 },set:(r,v)=>staged.set(r.path,v),delete:r=>staged.set(r.path,null)});
 for(const [p,v] of staged)records.set(p,v);return result}};
 const store=ledger(db),sold=()=>records.get('billingStats/foundingLifetime').sold;
 const run=(uid,funding='paid',env='production',revoked=false)=>store.verify(uid,{productId:'ttc.premium.founding',token:uid,store:'app-store'},env,async()=>({plan:'lifetime',paidThroughMs:null,id:uid,revoked,funding}));
 await run('a','complimentary');await run('b','paid','sandbox');assert.equal(sold(),499);
 await run('c');await run('c');assert.equal(sold(),500);
 assert.equal(records.get('subscriptionEntitlements/c').lifetimeOffer,'founding');
 await run('d');assert.equal(records.get('subscriptionEntitlements/d').lifetimeOffer,undefined);
 assert.equal(records.get('subscriptionEntitlements/d').plan,'lifetime');
 await run('c','paid','production',true);assert.equal(sold(),500);
});
test('only matching store proof supplies the funding classification',async()=>{
 const uid='test',productId='ttc.premium.founding',token='12345';
 const apple=price=>verifyApple({api:{getTransactionInfo:async()=>({signedTransactionInfo:'fixture'})},decode:async()=>({
  bundleId:appId,environment:'Production',appAccountToken:accountToken(uid),inAppOwnershipType:'PURCHASED',productId,
  purchaseDate:now-100,transactionId:token,originalTransactionId:'222',type:'Non-Consumable',price,currency:'USD'
 })},{token,productId},uid,'production',now);
 assert.equal((await apple(99990)).funding,'paid');assert.equal((await apple(0)).funding,'complimentary');
 assert.equal((await apple(undefined)).funding,undefined);
 const play=async p=>verifyPlay(async path=>path.startsWith('orders/')?p:{
  orderId:'abc',obfuscatedExternalAccountId:accountToken(uid),productLineItem:[{productId}],
  acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',purchaseStateContext:{purchaseState:'PURCHASED'}
 },{token,productId},uid,'production',now);
 const order={orderId:'abc',purchaseToken:token,state:'PROCESSED',total:{currencyCode:'USD',units:'99'}};
 assert.equal((await play(order)).funding,'paid');
 assert.equal((await play({...order,purchaseToken:'other'})).funding,undefined);
 assert.equal((await play({...order,total:{currencyCode:'USD',units:'0'}})).funding,'complimentary');
});
