'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { freeScanUsage } = require('./free-scan-usage');
const { subscriptionAccessReader } = require('./subscription-access');

function fixture() {
  const data = new Map([['approvedUsers/a',{enabled:true}],['approvedUsers/b',{enabled:true}]]);
  const doc = path => ({path, get: async () => ({exists:data.has(path),data:()=>structuredClone(data.get(path))})});
  let serial = Promise.resolve();
  const db = {
    doc, collection: path => ({doc: uid => doc(path+'/'+uid)}),
    runTransaction(fn) {
      const promise = serial.then(async()=>{
        const writes = [];
        const result = await fn({get:ref=>ref.get(), set:(ref,v)=>writes.push([ref.path,v])});
        for (const [path,value] of writes) data.set(path,structuredClone(value));
        return result;
      });
      serial = promise.catch(()=>{});
      return promise;
    },
  };
  const reject=(code,message)=>{throw Object.assign(Error(message),{code})};
  const service=freeScanUsage({db,readAccess:subscriptionAccessReader(db),reject});
  const call=(receipt,uid='a')=>service.claim({auth:{uid},data:{receipt,freeVersion:2}});
  return {data,service,call};
}
const id=i=>i.toString(16).padStart(32,'0');

test('Five account-wide saves, including simultaneous final-slot requests and a lost reply',async()=>{
  const {data,call,service}=fixture();
  const access=async pendingScan=>service.access({auth:{uid:'a'},data:{pendingScan,freeVersion:2}});
  assert.equal((await access()).savedIsbnScans,0);
  for (let i=1;i<=9;i++)assert.equal((await call(id(i))).savedIsbnScans,i);
  const results=await Promise.allSettled([call(id(10)),call(id(11))]);
  assert.equal(results[0].value.savedIsbnScans,10);
  assert.equal(results[1].reason.code,'resource-exhausted');
  assert.equal((await call(id(10))).savedIsbnScans,10);
  assert.equal((await access(id(10))).pendingScanClaimed,true);
  assert.equal((await access(id(11))).pendingScanClaimed,false);
  assert.equal((await call(id(10),'b')).savedIsbnScans,1);
  assert.deepEqual(data.get('freeScanUsage/a'),{receipts:[1,2,3,4,5,6,7,8,9,10].map(id)});
  assert.equal((await access()).savedIsbnScans,10);
});

test('Only approved Free accounts can claim receipts, with no client UID, plan, count or book fields',async()=>{
  const {data,call,service}=fixture();
  await assert.rejects(service.claim({data:{receipt:id(1)}}),{code:'unauthenticated'});
  for(const fields of [{receipt:'9780306406157'},{uid:'b'},{savedIsbnScans:0},{tier:'premium'},{isbn:'9780306406157'}])
    await assert.rejects(service.claim({auth:{uid:'a'},data:{receipt:id(1),...fields}}),{code:'invalid-argument'});
  await assert.rejects(call(id(1),'unapproved'),{code:'permission-denied'});
  data.set('approvedUsers/b',{enabled:false});
  await assert.rejects(call(id(1),'b'),{code:'permission-denied'});
  for(const plan of ['lifetime','annual']){
    data.set('subscriptionEntitlements/a',{store:'app-store',environment:'production',revoked:false,paidThroughMs:1,plan});
    await assert.rejects(call(id(1)),{code:'failed-precondition'});
  }
  assert.equal(data.has('freeScanUsage/a'),false);
  data.set('subscriptionEntitlements/a',{plan:'monthly',store:'app-store',environment:'production',revoked:false,paidThroughMs:1});
  assert.equal((await call(id(1))).savedIsbnScans,1);
  data.set('freeScanUsage/a',{receipts:'invalid'});
  await assert.rejects(call(id(2)),{code:'internal'});
});

test('A failed book-feed config read emits a non-authorizing transient sentinel; disabled, legacy, and enabled feeds remain compatible',async()=>{
  const plan={mobileLibrary:'premium',canUseWeb:true,plan:'lifetime'};
  let status='unavailable',reads=0;
  const db={doc:path=>{assert.equal(path,'appConfig/bookChangesV1');return {get:async()=>{
    reads++;
    if(status==='unavailable')throw Object.assign(Error('synthetic unavailable'),{code:14});
    return {data:()=>status==='missing'?undefined:{enabled:status==='enabled',epoch:'stable'},readTime:{seconds:2000000000,nanoseconds:1}};
  }}}};
  const service=freeScanUsage({db,readAccess:async()=>plan,reject:(code,message)=>{throw Object.assign(Error(message),{code})}});
  const request={auth:{uid:'synthetic'},data:{bookSync:1}};
  assert.deepEqual(await service.access(request),{...plan,bookSync:{version:1,unavailable:true}});
  assert.equal(reads,1);
  assert.deepEqual(await service.access({...request,data:{}}),plan);
  assert.equal(reads,1);
  status='disabled';assert.deepEqual(await service.access(request),plan);
  status='missing';assert.deepEqual(await service.access(request),plan);
  status='enabled';assert.deepEqual(await service.access(request),{...plan,bookSync:{version:1,epoch:'stable',seconds:2000000000,nanoseconds:1}});
  await assert.rejects(service.access({data:{bookSync:1}}),{code:'unauthenticated'});
});

test('versioned scan allowance retains old receipts across upgrades and downgrades',async()=>{
 const {service,call,data}=fixture(),auth={uid:'a'};
 const old=i=>service.claim({auth,data:{receipt:id(i)}});
 for(let i=1;i<=5;i++)await old(i);
 await assert.rejects(old(6),{code:'resource-exhausted'});
 assert.equal((await call(id(6))).savedIsbnScans,6);
 assert.equal((await service.access({auth,data:{}})).limits.books,20);
 const upgraded=await service.access({auth,data:{freeVersion:2}});
 assert.equal(upgraded.savedIsbnScans,6);
 assert.equal(upgraded.limits.books,25);
 assert.equal((await old(5)).savedIsbnScans,5);
 assert.equal(data.get('freeScanUsage/a').receipts.length,6);
 await assert.rejects(service.claim({auth,data:{receipt:id(7),freeVersion:3}}),{code:'invalid-argument'});
});
