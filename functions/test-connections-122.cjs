'use strict';
const assert=require('node:assert/strict');
const {connectionHandler}=require('./connections');
const id='a'.repeat(64),path='libraryConnectionsV1/'+id;
const records=new Map([
 [path,{ownerUid:'owner',guestUid:'reader',status:'accepted',collections:['owned'],libraryName:'Library',ownerEmail:'owner@example.com'}],
 ['approvedUsers/owner',{enabled:true}],
 ['approvedUsers/reader',{enabled:true}],
]);
const doc=p=>({path:p,get:async()=>({data:()=>records.get(p)})});
const db={
 doc,
 collection:name=>({doc:id=>doc(name+'/'+id)}),
 async runTransaction(work){
  const writes=[];
  const tx={
   get:async r=>({data:()=>records.get(r.path)}),
   update:(r,value)=>writes.push([r.path,value])
  };
  const result=await work(tx);
  for(const [p,v] of writes)records.set(p,{...records.get(p),...v});
  return result;
 }
};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const handler=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev'});
const request=(uid,collections=['tbr','wishlist'])=>({auth:{uid,token:{email:uid+'@example.com',email_verified:true}},data:{action:'editCollections',id,collections}});
(async()=>{
 const result=await handler(request('owner'));
 assert.equal(result.status,'updated');
 assert.deepEqual(records.get(path).collections,['tbr','wishlist']);
 assert.equal(records.get(path).libraryName,'Library','Other metadata stays untouched');
 await assert.rejects(handler(request('reader',['owned'])),{code:'permission-denied'});
 await assert.rejects(handler(request('owner',['owned','owned'])),{code:'invalid-argument'});
 await assert.rejects(handler(request('owner',['owned','privateNotes'])),{code:'invalid-argument'});
 await assert.rejects(handler(request('owner',[])),{code:'invalid-argument'});
 assert.deepEqual(records.get(path).collections,['tbr','wishlist'],'Rejected requests must not change access');
 records.set(path,{...records.get(path),status:'pending'});
 await assert.rejects(handler(request('owner',['owned'])),{code:'permission-denied'});
 records.set(path,{...records.get(path),status:'accepted'});
 records.set('approvedUsers/reader',{enabled:false});
 await assert.rejects(handler(request('owner',['owned'])),{code:'permission-denied'});
 console.log('PASS: owner-only shared-list updates, scope validation and rejected grant preservation');
})().catch(e=>{console.error(e);process.exitCode=1});
