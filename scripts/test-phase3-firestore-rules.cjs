'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,writeBatch,runTransaction}=require('firebase/firestore');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-ttc-subscriptions',firestore:{rules:fs.readFileSync('firestore.phase3-candidate.rules','utf8')}});
 try{
  const entitlement={store:'ttc-beta',source:'billing',environment:'production',plan:'lifetime',revoked:false};
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   await setDoc(doc(db,'appConfig','loanGuardsV1'),{version:1,ready:true});
   for(const uid of ['active','deleting','sandbox','revoked','suspended']){
    await setDoc(doc(db,'approvedUsers',uid),{enabled:uid!=='suspended',...(uid==='deleting'?{deleting:true}:{})});
    await setDoc(doc(db,'subscriptionEntitlements',uid),uid==='sandbox'?{...entitlement,store:'app-store',environment:'sandbox'}:uid==='revoked'?{...entitlement,revoked:true}:entitlement);
    await setDoc(doc(db,'users',uid),{name:'Fixture'});
    await setDoc(doc(db,'users',uid,'books','book'),{title:'Fixture book'});
    await setDoc(doc(db,'users',uid,'bookChangesV1','head'),{generation:1});
   }
  });
  for(const uid of ['active','deleting','sandbox','revoked','suspended']){
   const db=env.authenticatedContext(uid,{email_verified:true,email:uid+'@example.test'}).firestore();
   const access=uid==='active'?assertSucceeds:assertFails;
   const own=doc(db,'users',uid,'books','book');
   await access(getDoc(doc(db,'users',uid)));
   await access(getDoc(own));
   await access(getDocs(collection(db,'users',uid,'books')));
   await access(updateDoc(own,{title:'Edited fixture'}));
   await access(setDoc(doc(db,'users',uid,'books','new'),{title:'New fixture'}));
   await access(deleteDoc(own));
   await assertSucceeds(getDoc(doc(db,'approvedUsers',uid)));
   await assertFails(updateDoc(doc(db,'approvedUsers',uid),{deleting:false}));
   await assertFails(setDoc(doc(db,'users',uid,'bookChangesV1','head'),{generation:2}));
   await assertFails(setDoc(doc(db,'subscriptionEntitlements',uid),entitlement));
   const other=doc(db,'users',uid==='active'?'deleting':'active','books','other');
   await assertFails(getDoc(other));await assertFails(setDoc(other,{title:'Unauthorized'}));await assertFails(deleteDoc(other));
   await assertFails(getDoc(doc(db,'libraryConnectionsV1','other')));
   await assertFails(setDoc(doc(db,'libraryConnectionsV1','other'),{ownerUid:uid}));
  }
  // Ownership/share flags must be booleans if newly written. Do not force
  // existing malformed legacy records to migrate merely to save another field.
  const db=env.authenticatedContext('active',{email_verified:true,email:'active@example.test'}).firestore();
  for(const key of ['owned','borrowed','tbr','wishlist','lendable']){
   const fresh=doc(db,'users','active','books','new-'+key);
   for(const bad of ['true',1,null,{enabled:true}])await assertFails(setDoc(fresh,{title:'New',[key]:bad}));
   await assertSucceeds(setDoc(fresh,{title:'New',[key]:true}));
   await assertFails(updateDoc(fresh,{[key]:'false'}));
   await assertSucceeds(updateDoc(fresh,{[key]:false}));
  }
  await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'users','active','books','legacy'),{title:'Legacy',owned:'true',tbr:null}));
  const legacy=doc(db,'users','active','books','legacy');
  await assertSucceeds(getDoc(legacy));
  await assertSucceeds(updateDoc(legacy,{title:'Unrelated edit'}));
  await assertFails(updateDoc(legacy,{owned:'false'}));
  await assertSucceeds(updateDoc(legacy,{owned:true,tbr:false}));
  await assertSucceeds(deleteDoc(legacy));
  // Reserved copies deny direct deletion/ownership/format changes; private guard
  // records and rollout gate cannot be forged by owners or other users.
  const reserved=doc(db,'users','active','books','held');
  await env.withSecurityRulesDisabled(async ctx=>{const admin=ctx.firestore();await setDoc(doc(admin,'users','active','books','held'),{title:'Held',owned:true,borrowed:false,format:'Paperback'});await setDoc(doc(admin,'loanGuardsV1','active'),{version:1,locks:{held:'fixture-loan'}})});
  await assertSucceeds(updateDoc(reserved,{title:'Edited title',lendable:false}));
  for(const changes of [{owned:false},{borrowed:true},{format:'eBook'}])await assertFails(updateDoc(reserved,changes));
  await assertFails(deleteDoc(reserved));await assertFails(getDoc(doc(db,'loanGuardsV1','active')));
  await assertFails(setDoc(doc(db,'loanGuardsV1','active'),{version:1,locks:{}}));
  await assertFails(setDoc(doc(db,'appConfig','loanGuardsV1'),{version:1,ready:true}));
  // Real 50-item atomic batch: one reserved item fails every write; 49 other
  // copies share the owner-level guard, not 49 separate lock document reads.
  const books=Array.from({length:49},(_,i)=>doc(db,'users','active','books','batch-'+i));
  const seed=writeBatch(db);for(const book of books)seed.set(book,{title:'Fixture',owned:true});await assertSucceeds(seed.commit());
  const denied=writeBatch(db);for(const book of books)denied.delete(book);denied.delete(reserved);await assertFails(denied.commit());assert((await getDoc(books[0])).exists());
  const allowed=writeBatch(db);for(const book of books)allowed.delete(book);await assertSucceeds(allowed.commit());
  // If reconciliation is not ready, even unreserved destructive operations fail closed.
  await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'appConfig','loanGuardsV1'),{version:1,ready:false}));
  const unreserved=doc(db,'users','active','books','fresh');await assertSucceeds(setDoc(unreserved,{title:'Fresh',owned:true}));await assertFails(deleteDoc(unreserved));
  await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'appConfig','loanGuardsV1'),{version:1,ready:true});await deleteDoc(doc(ctx.firestore(),'loanGuardsV1','active'))});
  await assertSucceeds(deleteDoc(reserved));await assertSucceeds(deleteDoc(unreserved));
  // Simulate the backend's atomic reservation transaction against a competing
  // client deletion. Either the deletion or the reservation may win, never both.
  for(let i=0;i<3;i++){
   const bookId='race-'+i,book=doc(db,'users','active','books',bookId);
   await assertSucceeds(setDoc(book,{title:'Race',owned:true,format:'Paperback'}));
   await env.withSecurityRulesDisabled(async ctx=>{
    const admin=ctx.firestore(),ownerBook=doc(admin,'users','active','books',bookId),guard=doc(admin,'loanGuardsV1','active');
    const reserve=runTransaction(admin,async tx=>{const [source,prior]=await Promise.all([tx.get(ownerBook),tx.get(guard)]);if(!source.exists())throw Error('Book removed');tx.set(guard,{version:1,locks:{...(prior.data()?.locks||{}),[bookId]:'race-loan'}})});
    const result=await Promise.allSettled([reserve,deleteDoc(book)]);
    assert.equal(result.filter(x=>x.status==='fulfilled').length,1,'only one conflicting operation succeeds');
    if(result[0].status==='fulfilled'){assert((await getDoc(book)).exists());await deleteDoc(guard);await assertSucceeds(deleteDoc(book));}
    else assert(!(await getDoc(book)).exists());
   });
  }
  console.log('PASS: atomic loan protection, private guard and rollout gate, 49-copy batch, fail-closed migration, concurrent reservation/removal');
  // Exercise the real Admin SDK migration helper against the same demo emulator.
  const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
  const {lockId}=require('../functions-push/lending');
  const {verifyCoverage,reconcileEmulator}=require('./reconcile-loan-guards.cjs');
  const fixtureApp=initializeApp({projectId:'demo-ttc-subscriptions'},'phase3-reconciliation'),admin=getFirestore(fixtureApp);
  try{
   const uid='active',bookId='legacy-loan',loanId='1'.repeat(64),path='users/'+uid+'/books/'+bookId;
   await admin.doc(path).set({title:'Legacy physical book',owned:true,format:'Hardcover'});
   await admin.doc('libraryLoansV1/'+loanId).set({ownerUid:uid,bookId,status:'active'});
   await admin.doc('libraryLoanLocksV1/'+lockId(uid,bookId)).set({loanId});
   await admin.doc('appConfig/maintenance').set({enabled:true});
   await admin.doc('appConfig/loanGuardsV1').set({version:1,ready:false});
   assert.equal((await verifyCoverage(admin)).missing,1);
   await assert.rejects(reconcileEmulator(admin,{projectId:'thousandth-chapter-dev',writerVerified:true}),/isolated demo/);
   await assert.rejects(reconcileEmulator(admin,{projectId:'demo-ttc-subscriptions',writerVerified:false}),/verification required/);
   assert.equal((await verifyCoverage(admin)).ready,false);
   const result=await reconcileEmulator(admin,{projectId:'demo-ttc-subscriptions',writerVerified:true});
   assert.equal(result.ready,true);assert.equal(result.missing,0);assert.equal(result.invalid,0);
   assert.deepEqual((await admin.doc('loanGuardsV1/'+uid).get()).data(),{version:1,locks:{[bookId]:loanId}});
   await admin.doc('appConfig/maintenance').set({enabled:false});
   await assertFails(deleteDoc(doc(db,path)));
   // Wrong guard entries cause explicit audit failure rather than silent deletion.
   await admin.doc('loanGuardsV1/'+uid).set({version:1,locks:{[bookId]:'2'.repeat(64)}});
   assert.equal((await verifyCoverage(admin)).unexpected,1);
   await admin.doc('appConfig/loanGuardsV1').set({version:1,ready:false});
   await admin.doc('appConfig/maintenance').set({enabled:true});
   await assert.rejects(reconcileEmulator(admin,{projectId:'demo-ttc-subscriptions',writerVerified:true}),/inconsistent/);
   assert.equal((await verifyCoverage(admin)).ready,false);
   console.log('PASS: real emulator migration reconstructs legacy locks only after verified writer/maintenance, denies removal, and fails closed on inconsistency');
  }finally{await deleteApp(fixtureApp)}

  console.log('PASS: new or changed ownership/share/lending flags require Boolean values; unrelated edits to legacy records and repair/delete are preserved');
  console.log('PASS: active production member can use library; deletion-pending, sandbox, revoked, suspended, cross-account and forged server-owned records denied');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exitCode=1});
