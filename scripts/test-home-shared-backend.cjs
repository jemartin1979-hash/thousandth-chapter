const assert=require('node:assert/strict');const {profileConnections,homeSharedProjection,selectHomeSharedBooks}=require('../functions-push/connections');
const book={title:'Book',owned:true,tbr:true,added:'2026-12-01',status:'Reading',readings:[{finished:'2026-11-01',note:'private'},{finished:'2026-12-02'}],rating:5,notes:'private',shelf:'private',cover:'data:image/jpeg;base64,AAAA'};
for(const kind of ['recent','finished','reading','tbr','wishlist']){const p=homeSharedProjection(book,kind);for(const k of ['rating','notes','readings','shelf','owned','cover'])assert(!Object.hasOwn(p,k));assert.equal(Object.hasOwn(p,'added'),kind==='recent');assert.equal(Object.hasOwn(p,'sharedLastRead'),kind==='finished');assert.equal(Object.hasOwn(p,'sharedReading'),kind==='reading')}
assert.equal(selectHomeSharedBooks([book], 'finished',6).books[0].sharedLastRead,'2026-12-02');
const rows=new Map([['approvedUsers/a',{enabled:true}],['approvedUsers/b',{enabled:true}],['approvedUsers/c',{enabled:true}],['libraryConnectionsV1/'+'a'.repeat(64),{ownerUid:'a',guestUid:'b',status:'accepted',collections:['tbr'],libraryName:'A'}]]);
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code}}
const doc=k=>({get:async()=>({data:()=>rows.get(k)})});const query={where(){return this},orderBy(){return this},limit(){return this},get:async()=>({docs:[{data:()=>book}]})};const db={doc,collection:p=>p==='libraryConnectionsV1'?{doc:id=>doc(p+'/'+id)}:query,runTransaction:async fn=>fn({get:r=>r.get()})};
const handler=profileConnections({db,HttpsError,project:()=> 'thousandth-chapter-dev'});
const call=(uid,kind)=>handler({auth:{uid,token:{email:uid+'@x.test',email_verified:true}},data:{action:'homeRow',id:'a'.repeat(64),kind}});
(async()=>{
 for(const blocked of ['a','b']){
  const guarded=profileConnections({db,HttpsError,project:()=> 'thousandth-chapter-dev',
   readSubscriptionAccess:async uid=>({premiumFeatures:uid===blocked?[]:['connectedLibraries']})});
  await assert.rejects(guarded({auth:{uid:'b',token:{email:'b@x.test',email_verified:true}},
   data:{action:'homeRow',id:'a'.repeat(64),kind:'tbr'}}),/Premium/);
 }
 await assert.rejects(call('c','tbr'),{code:'permission-denied'});await assert.rejects(call('b','finished'),{code:'permission-denied'});assert.equal((await call('b','tbr')).books.length,1);rows.get('libraryConnectionsV1/'+'a'.repeat(64)).collections=['readHistory'];assert.equal((await call('b','finished')).books[0].sharedLastRead,'2026-12-02');await assert.rejects(call('b','tbr'),{code:'permission-denied'});console.log('PASS: shared Home rows require explicit scope and never return private notes, ratings or full history')})().catch(e=>{console.error(e);process.exitCode=1});
