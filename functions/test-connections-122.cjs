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
   update:(r,value)=>writes.push([r.path,value]),
   delete:r=>writes.push([r.path,null])
  };
  const result=await work(tx);
  for(const [p,v] of writes){if(v===null)records.delete(p);else records.set(p,{...records.get(p),...v});}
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
 records.set('approvedUsers/reader',{enabled:true});
 const {subscriptionAccessReader}=require('./subscription-access');
 const premiumHandler=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:subscriptionAccessReader(db,()=>1000)});
 const paid={plan:'annual',store:'app-store',environment:'production',revoked:false,paidThroughMs:1001};
 await assert.rejects(premiumHandler(request('owner')),/requires Premium/);
 records.set('subscriptionEntitlements/owner',paid);
 await assert.rejects(premiumHandler(request('owner')),/Recipient access/);
 records.set('subscriptionEntitlements/reader',paid);
 assert.equal((await premiumHandler(request('owner'))).status,'updated');
 records.set('subscriptionEntitlements/owner',{...paid,paidThroughMs:1000});
 await assert.rejects(premiumHandler(request('owner')),/requires Premium/);
 const revoke=request('owner');revoke.data.action='revoke';
 assert.equal((await premiumHandler(revoke)).status,'revoked');
 assert.equal(records.has(path),false);
 console.log('PASS: shared-list scope, Premium access for both accounts, expiry, and revocation after expiry');
})().catch(e=>{console.error(e);process.exitCode=1});
