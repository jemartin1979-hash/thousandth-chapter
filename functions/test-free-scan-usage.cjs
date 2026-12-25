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
  const call=(receipt,uid='a')=>service.claim({auth:{uid},data:{receipt}});
  return {data,service,call};
}
const id=i=>i.toString(16).padStart(32,'0');

test('Five account-wide saves, including simultaneous final-slot requests and a lost reply',async()=>{
  const {data,call,service}=fixture();
  const access=async pendingScan=>service.access({auth:{uid:'a'},data:{pendingScan}});
  assert.equal((await access()).savedIsbnScans,0);
  for (let i=1;i<=4;i++)assert.equal((await call(id(i))).savedIsbnScans,i);
  const results=await Promise.allSettled([call(id(5)),call(id(6))]);
  assert.equal(results[0].value.savedIsbnScans,5);
  assert.equal(results[1].reason.code,'resource-exhausted');
  assert.equal((await call(id(5))).savedIsbnScans,5);
  assert.equal((await access(id(5))).pendingScanClaimed,true);
  assert.equal((await access(id(6))).pendingScanClaimed,false);
  assert.equal((await call(id(5),'b')).savedIsbnScans,1);
  assert.deepEqual(data.get('freeScanUsage/a'),{receipts:[1,2,3,4,5].map(id)});
  assert.equal((await access()).savedIsbnScans,5);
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

test('Feed lookup failure differs from disabled feed and never grants a cursor', async()=>{
 const plan={mobileLibrary:'premium',canUseWeb:true};
 let config=null;
 const db={doc:path=>({get:async()=>{assert.equal(path,'appConfig/bookChangesV1');if(!config)throw Object.assign(Error(),{code:14});return {data:()=>config,readTime:{seconds:50,nanoseconds:1}}}})};
 const service=freeScanUsage({db,readAccess:async()=>plan});
 const ask=bookSync=>service.access({auth:{uid:'a'},data:{bookSync}});
 assert.deepEqual(await ask(1),{...plan,bookSync:{version:1,unavailable:true}});
 assert.deepEqual(await ask(0),plan);
 config={enabled:false};assert.deepEqual(await ask(1),plan);
 config={enabled:true,epoch:'beta'};assert.deepEqual((await ask(1)).bookSync,{version:1,epoch:'beta',seconds:50,nanoseconds:1});
});
