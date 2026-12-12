'use strict';
const assert=require('node:assert/strict');
const {connectionHandler,publicRevision}=require('./connections');
const id='a'.repeat(64),bookId='book-1';
const base={title:'A Good Book',author:'Original Author',owned:true,format:'Hardcover',notes:'PRIVATE',price:29.99,rating:4.5,signaturePhoto:'private'};
const data=new Map([
 ['libraryConnectionsV1/'+id,{ownerUid:'owner',guestUid:'guest',status:'accepted',role:'contributor',collections:['owned'],libraryName:'Family'}],
 ['approvedUsers/owner',{enabled:true}],['approvedUsers/guest',{enabled:true}],
 ['users/owner/books/'+bookId,{...base}]
]);
const ref=path=>({path,get:async()=>({data:()=>data.get(path)})});
let writes=0;
const db={doc:ref,collection:name=>({doc:id=>ref(name+'/'+id)}),runTransaction:async work=>{
 const pending=[];
 const tx={
  get:async r=>({data:()=>data.get(r.path),exists:data.has(r.path)}),
  update:(r,patch)=>pending.push(()=>data.set(r.path,{...data.get(r.path),...patch})),
  set:(r,value)=>pending.push(()=>data.set(r.path,value))
 };
 const out=await work(tx);pending.forEach(f=>{f();writes++});return out;
}};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const service=connectionHandler({db,HttpsError,Filter:{where(){}},FieldPath:{documentId(){}},project:()=> 'thousandth-chapter-dev'});
const req=(uid,changes,revision=publicRevision(data.get('users/owner/books/'+bookId)))=>({auth:{uid,token:{email:uid+'@example.com',email_verified:true}},data:{action:'editMetadata',id,bookId,expectedRevision:revision,changes}});
(async()=>{
 const oldHash=publicRevision(base);
 assert.equal((await service(req('guest',{title:'An Even Better Book'}))).status,'updated');
 const saved=data.get('users/owner/books/'+bookId);
 assert.equal(saved.title,'An Even Better Book');
 for(const k of ['notes','price','rating','signaturePhoto','owned'])assert.deepEqual(saved[k],base[k],'Protected '+k);
 assert.notEqual(publicRevision(saved),oldHash);
 await assert.rejects(service(req('guest',{notes:'exposed'})),{code:'invalid-argument'});
 await assert.rejects(service(req('guest',{owned:false})),{code:'invalid-argument'});
 await assert.rejects(service(req('guest',{title:'bad'},oldHash)),{code:'aborted'});
 await assert.rejects(service(req('owner',{title:'owner via guest endpoint'})),{code:'permission-denied'});
 data.set('libraryConnectionsV1/'+id,{...data.get('libraryConnectionsV1/'+id),role:'viewer'});
 await assert.rejects(service(req('guest',{title:'bad'})),{code:'permission-denied'});
 data.set('libraryConnectionsV1/'+id,{...data.get('libraryConnectionsV1/'+id),role:'contributor',collections:['wishlist']});
 await assert.rejects(service(req('guest',{title:'bad'})),{code:'permission-denied'});
 assert.equal(data.get('users/owner/books/'+bookId).title,'An Even Better Book');
 assert.ok([...data.keys()].some(k=>k.startsWith('libraryContributorEditsV1/')),'Audit trail required');
 console.log('PASS: contributor writes are scoped, revision checked, audited and private fields remain unchanged');
})().catch(e=>{console.error(e);process.exitCode=1});
