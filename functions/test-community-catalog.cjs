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
 await assert.rejects(lookup({openISBN:true,isbn,extra:1}),{code:'invalid-argument'});
 access={...free,savedIsbnScans:5};
 assert.equal((await lookup({isbn})).books[0].isbn,isbn);
 assert.equal(access.savedIsbnScans,5);
 access={...free,savedIsbnScans:10};
 await assert.rejects(lookup({isbn,openISBN:true}),{code:'permission-denied'});
 assert.equal((await lookup({title:'A book'})).books.length,1);
 assert.equal((await lookup({author:'A writer'})).books.length,1);
 await assert.rejects(lookup({isbn,savedIsbnScans:0,tier:'premium'}),{code:'permission-denied'});
 await assert.rejects(proposal(),{code:'permission-denied'});
 access=resolveSubscriptionAccess(plan,200);
 await assert.rejects(lookup({isbn}),{code:'permission-denied'});
 await assert.rejects(proposal(),{code:'permission-denied'});
 assert.deepEqual(reads,[isbn,isbn]);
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

test('automatic catalog publication, private confirmations, delegated review and revocation',async()=>{
 const data=new Map(),approved=new Set(['owner','trusted','user1','user2','user3','user4','user5','user6']);
 const snapshot=k=>({id:k.split('/').at(-1),data:()=>k.startsWith('approvedUsers/')?{enabled:approved.has(k.split('/')[1])}:data.get(k)});
 const doc=k=>({k,get:async()=>snapshot(k),set:async row=>data.set(k,row)});
 const db={
  doc,
  collection:name=>({
   doc:id=>doc(name+'/'+id),
   where:(field,op,value)=>{
    if(op==='in'&&field==='record.isbn')return {get:async()=>({docs:value.filter(id=>data.has(name+'/'+id)).map(id=>snapshot(name+'/'+id))})};
    const docs=[...data.keys()].filter(k=>k.startsWith(name+'/')&&data.get(k)[field]===value).map(snapshot);
    return {limit:()=>({get:async()=>({docs})}),count:()=>({get:async()=>({data:()=>({count:docs.length})})})}}
  }),
  runTransaction:work=>work({get:ref=>ref.get(),set:({k},v,opts)=>data.set(k,opts?.merge?{...data.get(k),...v}:v),update:({k},v)=>data.set(k,{...data.get(k),...v})})
 };
 const catalog=service({db,project:()=>'thousandth-chapter-dev',ownerUid:'owner',
  accountFor:async uid=>({email:uid+'@example.test',emailVerified:true}),
  ownerCheck:r=>{if(r.auth?.uid!=='owner')throw Error('owner only')},
  fetcher:async()=>({ok:false}),readAccess:async()=>({canChangeBooks:true,premiumFeatures:['fullLookup']}),
  HttpsError:class extends Error{constructor(code,m){super(m);this.code=code}}});
 const request=(uid,data)=>({auth:{uid,token:{email_verified:true}},data});
 const review=(uid,action,body={})=>catalog.review(request(uid,{action,...body}));
 const grant=trusted=>review('owner','setRole',{uid:'trusted',email:'trusted@example.test',trusted});
 const send=(uid,...editions)=>catalog.proposeOwnBook(request(uid,{editions,trusted:true,owner:true}));
 const find=async isbn=>(await catalog.lookup(request('user1',{isbn}))).books[0];
 const book={...privateBook,format:'Paperback',narrator:'private',durationMinutes:90};
 const check=(uid,...editions)=>catalog.proposeOwnBook(request(uid,{editions,checkOnly:true}));
 await assert.rejects(catalog.proposeOwnBook({data:{editions:[book]}}),{code:'permission-denied'});
 await assert.rejects(send('unknown',book),{code:'permission-denied'});
 await assert.rejects(send('user1',...Array(21).fill(book)),{code:'invalid-argument'});
 await assert.rejects(review('user1','setRole',{uid:'user1',trusted:true}),/owner only/);
 await assert.rejects(review('user1','list'),{code:'permission-denied'});
 assert.deepEqual((await send('user1',book,book)).matches,[null,null]);
 for(let n=0;n<5;n++)await send('user1',book);
 await send('user2',{...book,isbn:'0306406152',notes:'other',price:99});
 await send('user3',book);await send('user4',book);
 await send('user5',{...book,pages:700});
 assert.equal(await find(isbn),undefined);
 const queue=await review('owner','list');
 assert.equal(queue.items.length,2);assert.equal(queue.items[0].count,4);
 assert.doesNotMatch(JSON.stringify(queue),/confirmations|user1|private|price|rating|uid|history|narrator/);
 assert.doesNotMatch(JSON.stringify([...data.values()]),/user1|private|user2|rating|signaturePhoto/);
 assert.equal((await send('user5',{...book,title:'A BOOK'})).matches[0],isbn);
 assert.equal((await find(isbn)).pages,123);
 const before=JSON.stringify([...data]);
 assert.deepEqual((await check('user1',book,{...book,pages:888},{...book,isbn:'9780980200447'})).matches,[isbn,null,null]);
 assert.equal(JSON.stringify([...data]),before);
 assert.equal((await send('user6',{...book,genre:'Personal choice'})).matches[0],isbn);
 assert.equal((await find(isbn)).genre,undefined);
 await grant(true);
 assert.equal((await review('trusted','access')).trusted,true);
 await assert.rejects(review('trusted','setRole',{uid:'user1',trusted:true}),/owner only/);
 await assert.rejects(review('trusted','queueStarter'),{code:'permission-denied'});
 const audio={...book,isbn:'9780141439518',format:'Audiobook',durationMinutes:830,narrator:'A Reader',pages:999};
 assert.equal((await send('trusted',audio)).matches[0],audio.isbn);
 const published=await find(audio.isbn);
 assert.equal(published.narrator,'A Reader');assert.equal(published.durationMinutes,830);assert.equal(published.pages,undefined);
 assert.equal((await send('trusted',{...audio,title:'Different book'})).matches[0],null);
 assert.equal((await find(audio.isbn)).title,book.title);
 const pending={...book,isbn:'9780980200447'};
 await send('user6',pending);const list=await review('trusted','list');
 const id=list.items.find(x=>x.record.isbn===pending.isbn).id;
 await review('trusted','verify',{id});
 assert.equal((await find(pending.isbn)).isbn,pending.isbn);
 const refused={...book,isbn:'9781662523298'};
 await send('user1',refused);
 const rejectId=(await review('owner','list')).items.find(x=>x.record.isbn===refused.isbn).id;
 await review('trusted','reject',{id:rejectId});
 for(const uid of approved)await send(uid,refused);
 assert.equal(await find(refused.isbn),undefined);
 // Owner edits keep the submitted record and never write to a reader's library.
 const correction={...book,isbn:'9781982146702'};
 await send('user2',correction);
 const editId=(await review('owner','list')).items.find(x=>x.record.isbn===correction.isbn).id;
 await assert.rejects(review('trusted','editReview',{id:editId}),{code:'permission-denied'});
 const edit=await review('owner','editReview',{id:editId});
 const publish=(record,expected=edit.revision,uid='owner')=>review(uid,'publishCorrection',{id:editId,record,expected});
 await assert.rejects(publish(edit.submitted,edit.revision,'trusted'),{code:'permission-denied'});
 await assert.rejects(publish(edit.submitted,'stale'),{code:'aborted'});
 await assert.rejects(publish({...edit.submitted,notes:'secret'}),{code:'invalid-argument'});
 await assert.rejects(publish({...edit.submitted,author:'user@example.com'}),{code:'invalid-argument'});
 await assert.rejects(publish({...edit.submitted,isbn}),{code:'already-exists'});
 await assert.rejects(publish({...edit.submitted,pages:-1}),{code:'invalid-argument'});
 assert.equal((await publish({...edit.submitted,pages:457})).status,'verified');
 assert.equal((await find(correction.isbn)).pages,457);
 await assert.rejects(publish(edit.submitted),{code:'not-found'});
 await send('user3',{...correction,pages:500});
 const conflict=(await review('owner','list')).items.find(x=>x.record.isbn===correction.isbn);
 const second=await review('owner','editReview',{id:conflict.id});
 assert.equal(second.verified.pages,457);
 assert.equal(second.submitted.pages,500);
 const key='ttcCatalogEditionsV1/'+correction.isbn;
 data.get(key).record.pages=460;
 await assert.rejects(review('owner','publishCorrection',{id:conflict.id,record:second.submitted,expected:second.revision}),{code:'aborted'});
 const latest=await review('owner','editReview',{id:conflict.id});
 await review('owner','publishCorrection',{id:conflict.id,record:{...latest.submitted,pages:470},expected:latest.revision});
 assert.equal((await find(correction.isbn)).pages,470);
 assert.equal(data.get('ttcCatalogReviewV1/'+conflict.id).record.pages,500);
 await grant(false);
 await assert.rejects(review('trusted','list'),{code:'permission-denied'});
 await assert.rejects(review('trusted','verify',{id}),{code:'permission-denied'});
 assert.equal((await send('trusted',{...book,isbn:'9780061120084'})).matches[0],null);
 assert.equal(await find('9780061120084'),undefined);
});

test('only exact owner-reviewed public cover becomes searchable; details-only never admits an unseen image',async()=>{
 const data=new Map(),auth={uid:'owner',token:{email_verified:true}},isbn='9780306406157';
 const rec={isbn,title:'A book',author:'A writer',format:'Paperback'};
 const image='https://covers.openlibrary.org/b/id/123-L.jpg';
 let provider={title:rec.title,authors:[{name:rec.author}],identifiers:{isbn_13:[isbn]},cover:{large:image}};
 const snapshot=k=>({id:k.split('/').at(-1),data:()=>k.startsWith('approvedUsers/')?{enabled:true}:data.get(k)});
 const doc=k=>({k,get:async()=>snapshot(k)});
 const db={doc,collection:name=>({doc:id=>doc(name+'/'+id)}),
  runTransaction:work=>work({get:ref=>ref.get(),set:({k},v,opts)=>data.set(k,opts?.merge?{...data.get(k),...v}:v),update:({k},v)=>data.set(k,{...data.get(k),...v})})};
 const key='ttcCatalogEditionsV1/'+isbn,ref='ttcCatalogReviewV1/'+'c'.repeat(64);

 let policy={revision:1,flags:{catalog:true,open:true,openArt:true,google:true,enrich:true}},race=false;
 const requests=[];
 const catalog=service({db,providerPolicy:async tx=>tx&&race?{...policy,revision:2}:policy,ownerUid:'owner',ownerCheck:r=>{if(r.auth.uid!=='owner')throw Error('owner only')},project:()=>'thousandth-chapter-dev',
  fetcher:async url=>{requests.push(url);return {ok:url.includes('openlibrary.org'),json:async()=>({['ISBN:'+isbn]:provider})}},
  readAccess:async()=>({canChangeBooks:true,premiumFeatures:['fullLookup']}),HttpsError:class extends Error{constructor(code,m){super(m);this.code=code}}});
 const reset=()=>{data.delete(key);data.set(ref,{status:'underReview',record:rec});};
 const verify=(extra={},uid='owner')=>catalog.review({auth:{...auth,uid},data:{action:'verify',id:'c'.repeat(64),...extra}});
 const approved={coverApproval:{source:'openlibrary',url:'https://covers.openlibrary.org/b/id/123-M.jpg?default=false'}};
 const lookup=async()=> (await catalog.lookup({auth,data:{isbn}})).books[0];
 const initial=policy;
 policy={revision:1,flags:{catalog:false,open:false,openArt:false,google:false,enrich:false}};
 reset();await assert.rejects(verify(approved),{code:'failed-precondition'});
 await verify();assert.equal(requests.length,0);assert.equal(await lookup(),undefined);
 policy=initial;assert.equal((await lookup()).title,rec.title);
 policy={...initial,flags:{...initial.flags,google:false}};
 reset();await verify();assert.equal(requests.length,1);assert(requests[0].includes('openlibrary.org'));
 policy=initial;race=true;reset();await assert.rejects(verify(),{code:'aborted'});
 assert.equal(data.get(ref).status,'underReview');race=false;
 reset();assert.equal(await lookup(),undefined);
 let result=await verify({coverApproval:'omit'});assert.equal(result.coverApproved,false);assert.equal((await lookup()).cover,undefined);
 reset();await verify();assert.equal((await lookup()).cover,undefined,'legacy verify must not add unseen art');
 reset();assert.equal((await verify(approved)).coverApproved,true);assert.equal((await lookup()).cover,image);
 reset();await assert.rejects(verify({coverApproval:{source:'openlibrary',url:'https://covers.openlibrary.org/b/id/999-M.jpg'}}),{code:'failed-precondition'});
 assert.equal(await lookup(),undefined);assert.equal(data.get(ref).status,'underReview');
 for(const url of ['https://evil.example/b/id/123-M.jpg','https://covers.openlibrary.org/b/isbn/9781982146702-M.jpg','data:image/jpeg;base64,private']){
  await assert.rejects(verify({coverApproval:{source:'openlibrary',url}}),{code:'invalid-argument'});
 }
 data.set('ttcCatalogRolesV1/trusted',{trusted:true});
 await assert.rejects(verify(approved,'trusted'),{code:'permission-denied'});
 provider={...provider,authors:[{name:'Other author'}]};
 await assert.rejects(verify(approved),{code:'failed-precondition'});
 provider={...provider,authors:[{name:rec.author}],identifiers:{}};
 await assert.rejects(verify(approved),{code:'failed-precondition'});
 provider={...provider,identifiers:{isbn_13:[isbn]}};
 data.set(key,{status:'verified',record:{...rec,cover:'https://covers.openlibrary.org/b/id/456-L.jpg'},sources:{cover:'openlibrary'}});
 await assert.rejects(verify(approved),{code:'failed-precondition'});
 assert.equal((await lookup()).cover,'https://covers.openlibrary.org/b/id/456-L.jpg');
 policy={...initial,flags:{...initial.flags,open:false,openArt:false}};assert.equal((await lookup()).cover,undefined);policy=initial;
 await verify({coverApproval:'omit'});assert.equal((await lookup()).cover,'https://covers.openlibrary.org/b/id/456-L.jpg');
});

