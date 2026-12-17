const assert=require('node:assert/strict');const {profileConnections,homeSharedProjection,selectHomeSharedBooks}=require('../functions-push/connections');
const book={title:'Book',owned:true,tbr:true,added:'2026-12-01',status:'Reading',readings:[{finished:'2026-11-01',note:'private'},{finished:'2026-12-02'}],rating:5,notes:'private',shelf:'private',cover:'data:image/jpeg;base64,AAAA'};
for(const kind of ['recent','finished','reading','tbr','wishlist']){const p=homeSharedProjection(book,kind);for(const k of ['rating','notes','readings','shelf','owned'])assert(!Object.hasOwn(p,k));assert.equal(p.cover,book.cover);assert.equal(Object.hasOwn(p,'added'),kind==='recent');assert.equal(Object.hasOwn(p,'sharedLastRead'),kind==='finished');assert.equal(Object.hasOwn(p,'sharedReading'),kind==='reading')}
assert.equal(selectHomeSharedBooks([book], 'finished',6).books[0].sharedLastRead,'2026-12-02');
for(const cover of [
 'data:image/jpeg;base64,AAAA','data:image/png;base64,AAAA','data:image/webp;base64,AAAA',
 'https://covers.openlibrary.org/b/id/8503012-L.jpg','https://images.example.com/cover.jpg'
])assert.equal(homeSharedProjection({...book,cover,coverZoom:2,coverX:15,coverY:80},'tbr').cover,cover);
assert.deepEqual([homeSharedProjection({...book,coverZoom:2},'tbr').coverZoom,homeSharedProjection({...book,coverX:15},'tbr').coverX,homeSharedProjection({...book,coverY:80},'tbr').coverY],[2,15,80]);
for(const cover of ['http://example.com/a.jpg','file:///private/photo.jpg','javascript:alert(1)','https://user:pass@example.com/photo.jpg','https://example.com:8443/photo.jpg','data:image/svg+xml;base64,AAAA','data:image/jpeg;base64,not@base64','data:image/jpeg;base64,'+'A'.repeat(900000)])assert(!Object.hasOwn(homeSharedProjection({...book,cover},'tbr'),'cover'));
const large='data:image/jpeg;base64,'+'A'.repeat(899960);
const largeRows=Array.from({length:100},(_,i)=>({...book,title:String(i).padStart(3,'0'),cover:i%2?large.replace('data:','DATA:'):large}));
const preview=selectHomeSharedBooks(largeRows,'tbr',20);
assert.equal(preview.books.length,20);assert(preview.books.every(b=>b.cover.toLowerCase()===large.toLowerCase()));
const full=selectHomeSharedBooks(largeRows,'tbr',100);
assert.equal(full.books.length,100);assert(full.books.slice(0,20).every(b=>b.cover.toLowerCase()===large.toLowerCase()));
assert(full.coversTruncated);assert(full.books.reduce((sum,b)=>sum+(b.cover?.length||0),0)<=18*1024*1024);
const rows=new Map([['approvedUsers/a',{enabled:true}],['approvedUsers/b',{enabled:true}],['approvedUsers/c',{enabled:true}],['libraryConnectionsV1/'+'a'.repeat(64),{ownerUid:'a',guestUid:'b',status:'accepted',collections:['tbr'],libraryName:'A'}]]);
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code}}
const doc=k=>({get:async()=>({data:()=>rows.get(k)})});let lastLimit;const query={where(){return this},orderBy(){return this},limit(n){lastLimit=n;return this},get:async()=>({docs:[{data:()=>book}]})};const db={doc,collection:p=>p==='libraryConnectionsV1'?{doc:id=>doc(p+'/'+id)}:query,runTransaction:async fn=>fn({get:r=>r.get()})};
const handler=profileConnections({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']})});
const call=(uid,kind)=>handler({auth:{uid,token:{email:uid+'@x.test',email_verified:true}},data:{action:'homeRow',id:'a'.repeat(64),kind}});
(async()=>{
 for(const blocked of ['a','b']){
  const guarded=profileConnections({db,HttpsError,project:()=> 'thousandth-chapter-dev',
   readSubscriptionAccess:async uid=>({canUseWeb:uid!==blocked,premiumFeatures:['connectedLibraries']})});
  await assert.rejects(guarded({auth:{uid:'b',token:{email:'b@x.test',email_verified:true}},
   data:{action:'homeRow',id:'a'.repeat(64),kind:'tbr'}}),/Premium/);
 }
 for(const uid of ['a','b']){rows.set('approvedUsers/'+uid,{enabled:true,deleting:true});await assert.rejects(call('b','tbr'),{code:'permission-denied'});rows.set('approvedUsers/'+uid,{enabled:true})}
 await assert.rejects(call('c','tbr'),{code:'permission-denied'});await assert.rejects(call('b','finished'),{code:'permission-denied'});const allowed=await call('b','tbr');assert.equal(allowed.books.length,1);assert.equal(allowed.books[0].cover,book.cover);rows.get('libraryConnectionsV1/'+'a'.repeat(64)).collections=['readHistory'];assert.equal((await call('b','finished')).books[0].sharedLastRead,'2026-12-02');await assert.rejects(call('b','tbr'),{code:'permission-denied'});rows.get('libraryConnectionsV1/'+'a'.repeat(64)).collections=['recent'];await handler({auth:{uid:'b',token:{email:'b@x.test',email_verified:true}},data:{action:'homeRow',id:'a'.repeat(64),kind:'recent',all:true,preview:true}});assert.equal(lastLimit,21);await handler({auth:{uid:'b',token:{email:'b@x.test',email_verified:true}},data:{action:'homeRow',id:'a'.repeat(64),kind:'recent',all:true}});assert.equal(lastLimit,101);console.log('PASS: authorized recent preview reads at most 21 book documents, full shelf unchanged; scope and private fields protected')})().catch(e=>{console.error(e);process.exitCode=1});

