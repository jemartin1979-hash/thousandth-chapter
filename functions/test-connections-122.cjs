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
   set:(r,value)=>writes.push([r.path,value]),
   delete:r=>writes.push([r.path,null])
  };
  const result=await work(tx);
  for(const [p,v] of writes){if(v===null)records.delete(p);else records.set(p,{...records.get(p),...v});}
  return result;
 }
};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const handler=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']})});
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
 records.set('approvedUsers/reader',{enabled:true,deleting:true});
 await assert.rejects(handler(request('owner')),/Recipient access/);
 records.set('approvedUsers/reader',{enabled:false});
 await assert.rejects(handler(request('owner',['owned'])),{code:'permission-denied'});
 records.set('approvedUsers/reader',{enabled:true});
 const {subscriptionAccessReader}=require('./subscription-access');
 const premiumHandler=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:subscriptionAccessReader(db,()=>1000)});
 const paid={plan:'annual',store:'app-store',environment:'production',revoked:false,paidThroughMs:1001};
 await assert.rejects(premiumHandler(request('owner')),/requires Premium/);
 records.set('subscriptionEntitlements/owner',paid);
 await assert.rejects(premiumHandler(request('owner')),/Recipient access/);
 records.set('subscriptionEntitlements/reader',{...paid,store:'app-store',environment:'sandbox'});
 await assert.rejects(premiumHandler(request('owner')),/Recipient access/);
 records.set('subscriptionEntitlements/reader',paid);
 records.set('subscriptionEntitlements/owner',{...paid,store:'app-store',environment:'sandbox'});
 await assert.rejects(premiumHandler(request('owner')),/requires Premium/);
 records.set('subscriptionEntitlements/owner',paid);
 assert.equal((await premiumHandler(request('owner'))).status,'updated');
 records.set('subscriptionEntitlements/owner',{...paid,paidThroughMs:1000});
 await assert.rejects(premiumHandler(request('owner')),/requires Premium/);
 const revoke=request('owner');revoke.data.action='revoke';
 assert.equal((await premiumHandler(revoke)).status,'revoked');
 assert.equal(records.has(path),false);
 const stamp=Date.parse('2026-12-16T12:00:00Z'),day=new Date(stamp).toISOString().slice(0,10),hash='b'.repeat(64);
 records.set(path,{ownerUid:'owner',recipientEmail:'reader@example.com',recipientHash:hash,guestUid:'',status:'pending',expiresAt:stamp+86400000});
 records.set('invitationEmailLimits/global-'+day,{count:10});
 let deliveries=0;
 const mailHandler=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']}),now:()=>stamp,notify:async()=>{deliveries++;return 'sent'}});
 const resend={auth:{uid:'owner',token:{email:'owner@example.com',email_verified:true}},data:{action:'resend',id}};
 assert.equal((await mailHandler(resend)).emailStatus,'sent');
 assert.equal(deliveries,1);
 assert.equal(records.get('invitationEmailLimits/global-'+day).count,10);
 assert.equal(records.get('invitationEmailLimits/connection-global-'+day).count,1);
 records.set('invitationEmailLimits/connection-global-'+day,{count:10});
 assert.equal((await mailHandler(resend)).emailStatus,'limited');
 assert.equal(deliveries,1);
 console.log('PASS: isolated connected-library mail budget and daily limit; existing scope, Premium and revocation checks');
})().catch(e=>{console.error(e);process.exitCode=1});
