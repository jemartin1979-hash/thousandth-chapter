'use strict';
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldValue,FieldPath,Filter}=require('firebase-admin/firestore');
const {sharedEvents}=require('../functions-push/shared-changes');
const {profileConnections}=require('../functions-push/connections');
const {connectionHandler}=require('../functions/connections');
const {subscriptionAccessReader}=require('../functions-push/subscription-access');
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
const profile=profileConnections({...options,finishedPreviewEnabled:true}),handler=connectionHandler(options);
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
 await measureTraffic();
 // Real emulator transaction: cold and warm preview, live current books,
 // invalidation only on finished date changes, deny revoked and unapproved.
 await link.update({collections:['owned','readHistory']});
 const finished=more=>profile(request(guest,{action:'homeRow',id,kind:'finished',all:true,preview:true,...more}));
 const {invalidateFinishedPreview}=require('../functions-push/finished-preview');
 let finishedEvent=await change('finished-a',{owned:true,title:'Finished A',notes:'private',readings:[{finished:'2026-12-17'}]});
 await invalidateFinishedPreview(db,finishedEvent);
 const coldFinished=await finished(), warmFinished=await finished();
 assert.deepEqual(coldFinished,warmFinished);
 assert.equal(coldFinished.books[0].sharedLastRead,'2026-12-17');
 assert.equal(coldFinished.books[0].notes,undefined);
 finishedEvent=await change('finished-b',{owned:true,title:'Finished B',readings:[{finished:'2026-12-19'}]});
 await invalidateFinishedPreview(db,finishedEvent);
 assert.equal((await finished()).books[0].title,'Finished B');
 await db.doc('approvedUsers/'+owner).update({enabled:false});
 await assert.rejects(finished,e=>e.code==='permission-denied');
 await db.doc('approvedUsers/'+owner).update({enabled:true});
 await link.update({collections:['owned']});
 await assert.rejects(finished,e=>e.code==='permission-denied');
 await books.doc('finished-a').delete();await books.doc('finished-b').delete();
 console.log('PASS finished preview real emulator cold/warm, completion invalidation, no private data and live permission revocation');

 await link.update({acceptedAt:123});
 const alerts=[];
 // Explicitly opt in: missing preference deliberately means OFF in current backend.
 await db.doc('users/'+guest+'/preferences/notifications').set({wishlistMatch:true});
 const discover=require('../functions-push/discovery').discoveryAlerts({...options,deliverAlert:async a=>alerts.push(a)});
 const wish=db.doc('users/'+guest+'/books/wished');
 await wish.set({wishlist:true,title:'Another Story',author:'Alice'});
 const wishlistEdit=await change('book-103',{owned:true,title:'Another Story',author:'Alice'});
 await discover.bookEvent(wishlistEdit);await discover.bookEvent(wishlistEdit);
 assert.deepEqual(alerts.map(x=>x.uid),[guest]);
 await wish.set({wishlist:true,title:'Another Story',author:'Alice',isbn:'9780140328721'});
 await books.doc('book-103').delete();await discover.bookEvent(wishlistEdit);
 assert.equal(alerts.length,1,'stale event cannot alert for deleted book');
 await wish.delete();
 console.log('PASS targeted wishlist match and stale event checks');
 // Real Admin SDK transactions, durable projection and immediate grant checks.
 const projectedAlerts=[];
 const projected=require('../functions-push/discovery').discoveryAlerts({...options,
  cacheDeltas:true,persistDeltas:true,cacheOwnedBaselines:true,readAccess:subscriptionAccessReader(db),deliverAlert:async a=>projectedAlerts.push(a)});
 const guestChange=async (key,book)=>{
  const target=db.doc('users/'+guest+'/books/'+key),before=await target.get();
  await target.set(book);await projected.bookEvent({params:{uid:guest,bookId:key},data:{before,after:await target.get()}});
 };
 await books.doc('projection-a').set({owned:true,title:'Projection A',author:'Fixture'});
 await books.doc('projection-b').set({owned:true,title:'Projection B',author:'Fixture'});
 await guestChange('projection-wish-a',{wishlist:true,title:'Projection A',author:'Fixture'});
 const projection=db.doc('users/'+owner+'/bookChangesV1/_server/projections/ownedDiscoveryV1');
 const coldProjection=(await projection.get()).data();assert.ok(coldProjection?.rows?.length);
 await guestChange('projection-wish-b',{wishlist:true,title:'Projection B',author:'Fixture'});
 assert.equal((await projection.get()).data()?.version,coldProjection.version);
 assert.equal(projectedAlerts.length,2);
 await db.doc('subscriptionEntitlements/'+owner).update({revoked:true});
 await guestChange('projection-revoked',{wishlist:true,title:'Projection B',author:'Fixture'});
 assert.equal(projectedAlerts.length,2);
 await db.doc('subscriptionEntitlements/'+owner).update({revoked:false});
 await db.doc('users/'+guest+'/books/projection-wish-a').delete();
 await db.doc('users/'+guest+'/books/projection-wish-b').delete();
 await db.doc('users/'+guest+'/books/projection-revoked').delete();
 console.log('PASS real emulator owned projection reuse and current entitlement denial');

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

// Count admin SDK document results (minimum one per query) at the emulator.
// This is a repeatable regression budget, not a production billing estimate.
async function measureTraffic(){
 for(const uid of [owner,guest]){
  await db.doc('subscriptionEntitlements/'+uid).set({store:'ttc-beta',environment:'production',source:'billing',plan:'lifetime',revoked:false});
  await db.doc('users/'+uid+'/preferences/library').set({libraryName:'Test'});
 }
 for(let block=0;block<700;block+=350){
  const batch=db.batch();
  for(let i=block;i<block+350;i++)batch.set(books.doc('book-'+String(i).padStart(3,'0')),{title:'Book '+i,owned:true});
  await batch.commit();
 }
 let reads=0,bookDocs=0;
 const count=async (read,isBooks)=>{
  const snap=await read;reads+=Math.max(1,snap.size??1);
  if(isBooks)bookDocs+=snap.size??1;
  return snap;
 };
 const isBook=ref=>ref.path?.startsWith('users/'+owner+'/books/');
 const wrap=(q,isBooks=false)=>({
  doc:id=>wrap(q.doc(id),isBooks),where:(...args)=>wrap(q.where(...args),isBooks),
  orderBy:(...args)=>wrap(q.orderBy(...args),isBooks),limit:n=>wrap(q.limit(n),isBooks),
  startAfter:x=>wrap(q.startAfter(x),isBooks),get:()=>count(q.get(),isBooks),raw:q,isBooks
 });
 const metered={doc:path=>wrap(db.doc(path)),collection:path=>wrap(db.collection(path),path===books.path),
  runTransaction:fn=>db.runTransaction(tx=>fn({get:r=>count(tx.get(r.raw||r),r.isBooks||isBook(r.raw||r))}))};
 const params={...options,db:metered,readSubscriptionAccess:subscriptionAccessReader(metered)};
 const access=profileConnections(params),read=connectionHandler(params);
 const renew=async smart=>(await access(request(guest,{action:'list',...(smart?{sharedSync:1}:{})}))).connections[0];
 const page=fields=>read(request(guest,{action:'view',id,...fields}));
 // Replay one observed 10-minute trace from the old client's virtual clock.
 for(let step=0;step<40;step++){
  await renew(false);
  let cursor=null;
  do{const response=await page({cursor});cursor=response.nextCursor}while(step%5===0&&cursor);
 }
 const baseline={reads,bookDocs};
 assert.ok(baseline.bookDocs>=6560);
 reads=bookDocs=0;
 let prior;
 for(let i=0;i<10;i++){
  const next=(await renew(true)).sync;
  if(prior)assert.deepEqual(next,prior);
  prior=next;
 }
 const warm={reads,bookDocs};
 assert.equal(bookDocs,0);assert.ok(reads<=80);
 await change('book-649',{title:'Edited book',owned:true});
 reads=bookDocs=0;
 const current=(await renew(true)).sync;
 assert.notEqual(current.head,prior.head);
 const response=await page({grant:prior.grant,after:prior.at});
 assert.equal(response.books.length,1);assert.equal(response.books[0].title,'Edited book');
 assert.equal(bookDocs,1);
 console.log('SHARING_READ_TEST',JSON.stringify({baseline,warm,oneEdit:{reads,bookDocs}}));
}
