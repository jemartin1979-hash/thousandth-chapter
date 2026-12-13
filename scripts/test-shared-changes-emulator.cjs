'use strict';
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldValue,FieldPath,Filter}=require('firebase-admin/firestore');
const {sharedEvents}=require('../functions-push/shared-changes');
const {profileConnections}=require('../functions-push/connections');
const {connectionHandler}=require('../functions/connections');
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):\d+$/);
const app=initializeApp({projectId:'demo-ttc-subscriptions'},'sharing-emulator');
const db=getFirestore(app);
const events=sharedEvents({db:()=>db,serverTimestamp:()=>FieldValue.serverTimestamp()});
const id='d'.repeat(64),owner='owner-test',guest='guest-test';
const link=db.doc('libraryConnectionsV1/'+id),books=db.collection('users/'+owner+'/books');
const request=(uid,data)=>({auth:{uid,token:{email:uid+'@example.test',email_verified:true}},data});
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const options={db,HttpsError,FieldPath,Filter,project:()=>'thousandth-chapter-dev',
 readSubscriptionAccess:async uid=>({premiumFeatures:uid===owner||uid===guest?['connectedLibraries']:[]})};
const profile=profileConnections(options),handler=connectionHandler(options);
const list=async()=>{const result=await profile(request(guest,{action:'list',sharedSync:1}));assert.equal(result.sharedSync,1);return result.connections[0]?.sync};
const view=(more={})=>handler(request(guest,{action:'view',id,...more}));
async function change(bookId,book){
 const target=books.doc(bookId),before=await target.get();
 if(book)await target.set(book);else await target.delete();
 const event={params:{uid:owner,bookId},data:{before,after:await target.get()}};
 await events.book(event);return event;
}
(async()=>{
 await Promise.all([owner,guest].map(uid=>db.doc('approvedUsers/'+uid).set({enabled:true})));
 await link.set({ownerUid:owner,guestUid:guest,ownerEmail:'owner@example.test',libraryName:'Test',status:'accepted',collections:['owned'],borrowingAllowed:true});
 await books.doc('a').set({owned:true,title:'Before',notes:'Never share'});
 const first=await list(),page=await view({grant:first.grant});
 assert.equal(page.books[0].title,'Before');assert.ok(page.books[0].sharedSyncKey);assert.ok(!page.books[0].notes);
 const legacy=await view();assert.equal(legacy.books.length,1);assert.ok(!legacy.grant);
 await change('unshared',{wishlist:true,title:'Private'});
 assert.deepEqual(await list(),first);
 const edit=await change('a',{owned:true,title:'After',notes:'Private'});
 const next=await list();assert.notEqual(next.head,first.head);
 const fetchSince=proof=>view({grant:proof.grant,after:proof.at});
 let diff=await fetchSince(first);
 assert.equal(diff.delta,true);assert.equal(diff.books[0].title,'After');assert.ok(!diff.books[0].notes);
 assert.equal((await fetchSince(next)).books.length,0);
 const signal=db.doc('users/'+guest+'/syncHints/sharedV1');
 assert.deepEqual(Object.keys((await signal.get()).data()).sort(),['kind','nonce']);
 await change('a',{wishlist:true,title:'Hidden'});
 await events.book(edit); // repeated stale event cannot replay an older book
 diff=await fetchSince(next);assert.deepEqual(diff.removed,[page.books[0].sharedSyncKey]);assert.deepEqual(diff.books,[]);
 const cut=await list();await change('b',{owned:true,title:'New'});await change('b',null);
 assert.equal((await fetchSince(cut)).removed.length,1);
 const loanBefore=await list();
 await db.doc('libraryLoansV1/test').set({ownerUid:owner,bookId:'b'});
 await events.loan({data:{after:{data:()=>({kind:'loanRequest',loanId:'test'})}}});
 assert.notEqual((await list()).head,loanBefore.head);
 const before=await link.get();await link.update({collections:['wishlist']});
 const now=await list();assert.notEqual(now.grant,first.grant);
 await assert.rejects(()=>fetchSince(first),e=>e.code==='permission-denied');
 await db.doc('approvedUsers/'+owner).update({enabled:false});assert.equal(await list(),undefined);
 await db.doc('approvedUsers/'+owner).update({enabled:true});await link.delete();
 await events.connection({data:{before,after:await link.get()}});
 assert.equal((await signal.get()).data().kind,'access');assert.equal(await list(),undefined);
 await assert.rejects(()=>fetchSince(now),e=>e.code==='permission-denied');
 console.log('PASS shared grants, unchanged sessions, late delivery, loan markers, deletion, permission change and revocation');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>deleteApp(app));
