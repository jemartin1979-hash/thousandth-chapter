'use strict';
const assert=require('node:assert/strict');
const {isbn13,bibliographic,providerCover,publicEdition,providerRecord,mergeMissing}=require('./community-catalog');
const isbn='9780306406157';
assert.equal(isbn13('0-306-40615-2'),isbn);assert.equal(isbn13('9780306406158'),'');
const privateBook={isbn,title:'A book',author:'A writer',pages:'123',uid:'private',ownerUid:'private',bookId:'private',libraryName:'private',notes:'private',rating:5,owned:true,price:5,cover:'data:image/jpeg;base64,private',signaturePhoto:'private',readings:['private']};
assert.deepEqual(bibliographic(privateBook),{isbn,title:'A book',author:'A writer',pages:123});
assert.equal(publicEdition({status:'underReview',record:privateBook}),null);
assert.equal(publicEdition({status:'verified',record:privateBook,sources:{cover:'community'}}).cover,undefined);
assert.equal(providerCover('https://covers.openlibrary.org/b/id/123-L.jpg?private=secret','openlibrary'),'https://covers.openlibrary.org/b/id/123-L.jpg');
assert.equal(providerCover('https://covers.openlibrary.org.evil.test/b/id/1-L.jpg','openlibrary'),'');
assert.equal(providerCover('https://books.google.com/books/content?id=Ab123&private=secret','google'),'https://books.google.com/books/content?id=Ab123&printsec=frontcover&img=1&zoom=1');
const google={items:[{volumeInfo:{title:'Wrong edition',industryIdentifiers:[{identifier:'9780143127741'}],pageCount:900}},{volumeInfo:{title:'A book',authors:['A writer'],industryIdentifiers:[{identifier:'0306406152'}],publisher:'Publisher',pageCount:200,imageLinks:{thumbnail:'http://books.google.com/books/content?id=Ab123'}}}]};
const other=providerRecord('google',google,isbn);assert.equal(other.publisher,'Publisher');assert.equal(other.pages,200);
const merged=mergeMissing(bibliographic(privateBook),other,'google');
assert.equal(merged.record.pages,123);assert.equal(merged.record.publisher,'Publisher');assert.equal(merged.sources.cover,'google');assert.ok(merged.conflicts.some(x=>x.field==='pages'));
assert.equal(mergeMissing({isbn},{isbn:'9780143127741',publisher:'wrong'},'google').record.publisher,undefined);
assert.equal(mergeMissing({isbn},{isbn,cover:'https://covers.openlibrary.org/b/id/123-L.jpg'},'community').record.cover,undefined);
assert.equal(publicEdition({status:'verified',record:merged.record,sources:merged.sources}).cover,other.cover);
console.log('PASS: catalog bibliographic projection, ISBN identity, trusted online covers, conflict preservation and private field exclusion');

const {test}=require('node:test');
const {resolveSubscriptionAccess}=require('./subscription-access');
const {service}=require('./community-catalog');

test('catalog checks server access before looking up an ISBN or reading private cloud records',async()=>{
 const auth={uid:'tester',token:{email_verified:true}};
 const free=resolveSubscriptionAccess(null);
 const plan={plan:'annual',store:'app-store',environment:'production',revoked:false,paidThroughMs:200};
 let access={...free,savedIsbnScans:4};
 const reads=[];
 const edition={data:()=>({status:'verified',record:privateBook})};
 const catalog=service({
  HttpsError:class extends Error {constructor(code,message){super(message);this.code=code}},
  project:()=>'thousandth-chapter-dev',readAccess:async()=>access,
  db:{
   doc(path){return {get:async()=>{
    if(path.startsWith('users/'))reads.push(path);
    return {data:()=>path.includes('/books/')?privateBook:{enabled:true}};
   }}},
   collection(){return {
    where(){return this},orderBy(){return this},limit(){return this},async get(){return {docs:[edition]}},
    doc(key){return {async get(){reads.push(key);return edition},async create(){}}}
   }}
  }
 });
 const lookup=data=>catalog.lookup({auth,data}),proposal=()=>catalog.proposeOwnBook({auth,data:{bookId:'book'}});
 assert.equal((await lookup({isbn})).books[0].isbn,isbn);
 assert.equal(access.savedIsbnScans,4);
 access={...free,savedIsbnScans:5};
 assert.equal((await lookup({title:'A book'})).books.length,1);
 assert.equal((await lookup({author:'A writer'})).books.length,1);
 await assert.rejects(lookup({isbn,savedIsbnScans:0,tier:'premium'}),{code:'permission-denied'});
 await assert.rejects(proposal(),{code:'permission-denied'});
 access=resolveSubscriptionAccess(plan,200);
 await assert.rejects(lookup({isbn}),{code:'permission-denied'});
 await assert.rejects(proposal(),{code:'permission-denied'});
 assert.deepEqual(reads,[isbn]);
 access=resolveSubscriptionAccess(plan,199);
 assert.equal((await lookup({isbn})).books.length,1);
 assert.equal((await proposal()).status,'underReview');
 assert.ok(reads.includes('users/tester/books/book'));
});

test('owner reviews a public starter once, scoped submissions stay private and can be found after verification',async()=>{
 const data=new Map(),auth={uid:'u',token:{email_verified:true}};
 let consent={},owner=false;
 const snapshot=k=>({id:k.split('/').pop(),data:()=>data.get(k)});
 const db={
  doc:path=>({get:async()=>({data:()=>path.includes('/books/')?privateBook:path.includes('preferences/')?consent:{enabled:true}})}),
  collection:name=>({
   doc:id=>{const k=name+'/'+id;return {k,get:async()=>snapshot(k),create:async v=>{if(data.has(k))throw {code:6};data.set(k,v)}}},
   where:(field,op,value)=>{const docs=[...data.keys()].filter(k=>k.startsWith(name+'/')&&data.get(k)[field]===value).map(snapshot);
    return {limit:()=>({get:async()=>({docs})}),count:()=>({get:async()=>({data:()=>({count:docs.length})})})}}
  }),
  runTransaction:fn=>fn({get:ref=>ref.get(),set:({k},v)=>data.set(k,{...data.get(k),...v}),update:({k},v)=>data.set(k,{...data.get(k),...v})})
 };
 const catalog=service({db,project:()=>'thousandth-chapter-dev',ownerCheck:()=>{if(!owner)throw Error('owner only')},fetcher:async()=>({ok:false}),readAccess:async()=>({canChangeBooks:true,premiumFeatures:['fullLookup','cloudBackupAndSync']}),HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code}}});
 const review=(action,id)=>catalog.review({auth,data:{action,id}});
 const propose=()=>catalog.proposeOwnBook({auth,data:{bookId:'b',expectedIsbn:isbn}});
 await assert.rejects(review('list'),/owner only/);
 await assert.rejects(review('queueStarter'),/owner only/);
 await assert.rejects(propose(),{code:'failed-precondition'});
 consent={selectedBook:'b',isbn};
 assert.equal((await propose()).status,'underReview');
 assert.equal((await propose()).status,'alreadySubmitted');
 owner=true;await review('queueStarter');await review('queueStarter');
 const list=await review('list');
 assert.equal(list.items.length,2);assert.equal(list.verified,0);
 const local=list.items.find(x=>x.record.isbn===isbn);
 assert.deepEqual(local.record,bibliographic(privateBook));
 await review('reject',local.id);
 const first=list.items.find(x=>x.record.isbn==='9781982146702');
 await review('verify',first.id);
 assert.equal((await review('list')).verified,1);
 assert.equal((await catalog.lookup({auth,data:{isbn:first.record.isbn}})).books[0].title,'The Great Gatsby');
 await assert.rejects(review('reject',first.id),{code:'not-found'});
});
