const assert=require('node:assert/strict'),{createRequire}=require('node:module');
const requireFunctions=createRequire(require.resolve('../functions/package.json'));
const {initializeApp,deleteApp}=requireFunctions('firebase-admin/app');
const {getFirestore,Filter,FieldPath}=requireFunctions('firebase-admin/firestore');
const {HttpsError}=requireFunctions('firebase-functions/v2/https');
const {connectionHandler}=require('../functions/connections');
if(!process.env.FIRESTORE_EMULATOR_HOST)throw Error('Refusing to run against a live database.');
const app=initializeApp({projectId:'demo-ttc-sharing'},'connections-test'),db=getFirestore(app);
let clock=Date.now();
const handler=connectionHandler({db,Filter,FieldPath,HttpsError,project:()=>'thousandth-chapter-dev',now:()=>clock});
const user=(uid,email=uid+'@example.com',verified=true)=>({uid,token:{email,email_verified:verified}});
const owner=user('connection-owner'),guest=user('connection-guest'),stranger=user('connection-stranger'),unverified=user('connection-unverified',undefined,false),unapproved=user('connection-unapproved');
const call=(auth,action,data={})=>handler({auth,data:{action,...data}});
(async()=>{
 try{
  for(const u of [owner,guest,stranger,unverified])await db.doc('approvedUsers/'+u.uid).set({enabled:true});
  const b=db.batch(),base='users/'+owner.uid;
  b.set(db.doc(base+'/preferences/library'),{libraryName:'Owner’s library'});
  for(let i=0;i<35;i++)b.set(db.doc(base+'/books/tbr-'+String(i).padStart(2,'0')),{title:'TBR '+i,tbr:true,owned:i===0,wishlist:i===1,price:43,rating:5,notes:'private',signaturePhoto:'data:image/png;base64,abcd',cover:'data:image/jpeg;base64,abcd',shelf:'private'});
  b.set(db.doc(base+'/books/inventory'),{title:'Inventory only',owned:true});b.set(db.doc(base+'/books/wish'),{title:'Wishlist only',wishlist:true});await b.commit();
  await assert.rejects(call(null,'list'),{code:'permission-denied'});
  await assert.rejects(call(unapproved,'list'),{code:'permission-denied'});
  await assert.rejects(call(unverified,'list'),{code:'permission-denied'});
  await assert.rejects(call(owner,'invite',{email:owner.token.email,collections:['owned']}),{code:'invalid-argument'});
  await assert.rejects(call(owner,'invite',{email:guest.token.email,collections:[]}),{code:'invalid-argument'});
  assert.equal((await call(owner,'invite',{email:guest.token.email,collections:['tbr','invalid','tbr']})).status,'pending');
  assert.equal((await call(stranger,'list')).connections.length,0);
  const sent=(await call(owner,'list')).connections[0],id=sent.id;
  assert.deepEqual(sent.collections,['tbr']);
  assert.equal((await call(guest,'list')).connections[0].libraryName,'Owner’s library');
  await assert.rejects(call(owner,'accept',{id}),{code:'permission-denied'});
  await assert.rejects(call(stranger,'accept',{id}),{code:'permission-denied'});
  await assert.rejects(call(guest,'view',{id}),{code:'permission-denied'});
  await assert.rejects(call(owner,'invite',{email:guest.token.email,collections:['owned']}),{code:'already-exists'});
  await call(guest,'accept',{id});
  await assert.rejects(call(stranger,'view',{id}),{code:'permission-denied'});
  await assert.rejects(call(stranger,'revoke',{id}),{code:'permission-denied'});
  const p=await call(guest,'view',{id});assert.equal(p.books.length,30);assert(p.nextCursor);assert.deepEqual(p.collections,['tbr']);
  const p2=await call(guest,'view',{id,cursor:p.nextCursor});assert.equal(p2.books.length,5);assert.equal(p2.nextCursor,null);
  for(const book of [...p.books,...p2.books]){assert(book.title.startsWith('TBR'));for(const field of ['owned','wishlist','price','rating','notes','signaturePhoto','cover','shelf'])assert(!Object.hasOwn(book,field))}
  // Guest remains bound to UID after an email change. A different UID with old email does not inherit access.
  assert.equal((await call(user(guest.uid,'changed@example.com'),'view',{id})).books.length,30);
  await assert.rejects(call(user(stranger.uid,guest.token.email),'view',{id}),{code:'permission-denied'});
  await db.doc('approvedUsers/'+owner.uid).update({enabled:false});await assert.rejects(call(guest,'view',{id}),{code:'permission-denied'});await db.doc('approvedUsers/'+owner.uid).update({enabled:true});
  await call(owner,'revoke',{id});await assert.rejects(call(guest,'view',{id}),{code:'permission-denied'});
  await call(owner,'invite',{email:guest.token.email,collections:['owned','wishlist']});await call(guest,'accept',{id});
  const union=await call(guest,'view',{id});assert.equal(union.books.length,4);assert(union.books.some(x=>x.title==='Inventory only'));assert(union.books.some(x=>x.title==='Wishlist only'));assert(union.books.every(x=>!Object.hasOwn(x,'tbr')));
  await call(guest,'leave',{id});assert.equal((await call(owner,'list')).connections.length,0);
  await call(owner,'invite',{email:guest.token.email,collections:['owned']});clock+=8*86400000;await assert.rejects(call(guest,'accept',{id}),{code:'permission-denied'});
  assert.equal((await call(guest,'list')).connections[0].status,'expired');
  console.log('PASS: Connected Libraries real emulator: verified approval, targeted consent, selection and pagination, union, private fields, guest UID, owner suspension, revoke, leave and expiry');
 }finally{await deleteApp(app)}
})().catch(e=>{console.error(e);process.exit(1)});
