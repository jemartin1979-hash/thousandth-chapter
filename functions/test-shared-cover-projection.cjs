'use strict';
const assert=require('node:assert/strict');
const {projectBook,connectionHandler}=require('./connections');
const id='a'.repeat(64);
const photo='data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const rec={title:'Book',owned:true,cover:photo,coverZoom:1.3,coverX:30,coverY:40,notes:'private',signaturePhoto:'private',rating:5,price:10,readings:[]};
const result=projectBook(rec,['owned']);
const {selectHomeSharedBooks}=require('../functions-push/connections');
const active={...rec,status:'Reading',added:'2026-12-01',currentPage:72,listeningMinutes:145,listeningPercent:42,sharedReading:true,readingStatus:true};
for(const canShare of [true,false]){
 const inventory=projectBook(active,canShare?['owned','readingStatus']:['owned']);
 const recent=selectHomeSharedBooks([active],'recent',6,canShare).books[0];
 for(const book of [inventory,recent]){
  assert.equal(book.sharedReading,canShare?true:undefined);
  for(const key of ['status','readingStatus','notes','currentPage','listeningMinutes','listeningPercent','readings'])
   assert(!Object.hasOwn(book,key));
 }
}
const finished={...active,status:'Finished'};
assert.equal(projectBook(finished,['readingStatus']).sharedReading,undefined);
assert.equal(selectHomeSharedBooks([finished,active],'reading',6).books.length,1);
assert.equal(selectHomeSharedBooks([active],'reading',6,false).books.length,0);
assert.equal(result.cover,photo);
assert.equal(result.coverZoom,1.3);assert.equal(result.coverX,30);assert.equal(result.coverY,40);
for(const k of ['notes','signaturePhoto','rating','price','readings'])assert(!Object.hasOwn(result,k));
for(const cover of ['data:image/svg+xml;base64,AAAA','https://user:password@example.com/image.jpg','http://example.com/image.jpg','data:image/jpeg;base64,'+'A'.repeat(900000)])assert.equal(projectBook({...rec,cover},['owned']).cover,undefined);
for(const cover of ['https://example.com/image.jpg','https://covers.openlibrary.org/b/id/1.jpg','data:image/png;base64,AAAA','data:image/webp;base64,AAAA'])assert.equal(projectBook({...rec,cover},['owned']).cover,cover);
const large='data:image/jpeg;base64,'+'A'.repeat(800000);
const docs=Array.from({length:31},(_,i)=>({id:String(i).padStart(2,'0'),data:()=>({...rec,cover:large})}));
const rows=new Map([['approvedUsers/owner',{enabled:true}],['approvedUsers/guest',{enabled:true}],['approvedUsers/other',{enabled:true}],['libraryConnectionsV1/'+id,{ownerUid:'owner',guestUid:'guest',status:'accepted',collections:['owned'],libraryName:'Test Library'}]]);
const doc=k=>({get:async()=>({data:()=>rows.get(k)})});
function query(start=0){return {where(){return this},orderBy(){return this},startAfter(cursor){return query(Number(cursor)+1)},limit(){return this},get:async()=>({docs:docs.slice(start,start+31)})}}
const db={doc,collection:p=>p==='libraryConnectionsV1'?{doc:i=>doc(p+'/'+i)}:query(),runTransaction:async fn=>fn({get:r=>r.get()})};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const call=connectionHandler({db,Filter:{where:()=>({}),or:()=>({})},FieldPath:{documentId:()=>''},HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']})});
const req=(uid,cursor)=>call({auth:{uid,token:{email:uid+'@example.com',email_verified:true}},data:{action:'view',id,cursor}});
(async()=>{await assert.rejects(req('other',null),{code:'permission-denied'});let cursor=null,count=0,pages=0;do{const p=await req('guest',cursor);assert(p.books.length>0);assert(Buffer.byteLength(JSON.stringify(p))<6*1024*1024);for(const book of p.books){assert.equal(book.cover,large);assert(!Object.hasOwn(book,'notes'))}count+=p.books.length;cursor=p.nextCursor;assert(++pages<10)}while(cursor);assert.equal(count,31);rows.get('libraryConnectionsV1/'+id).status='revoked';await assert.rejects(req('guest',null),{code:'permission-denied'});console.log('PASS: shared photo projection, crop, privacy, access checks and bounded pagination')})().catch(e=>{console.error(e);process.exitCode=1});
