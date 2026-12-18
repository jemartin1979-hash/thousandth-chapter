'use strict';
// Phase 3 rollout aid. Read-only inspection is supported on the exact target
// project, but reconciliation/ready writes are intentionally emulator-only here.
// A separate approved release job must verify that EVERY deployed writer uses
// the atomic index, maintenance is active, and no legacy invocation remains.
const {lockId,isPhysicalOwned}=require('../functions-push/lending');
const {guardRef,decodeGuard,encodeGuard,writeGuard,safeId,hex}=require('../functions-push/loan-guards');
const activeStatuses=['requested','approved','active','returnPending'];
const cfg=db=>db.doc('appConfig/loanGuardsV1');
const maintenance=db=>db.doc('appConfig/maintenance');
const assert=(condition,message)=>{if(!condition)throw Error(message)};
async function inspect(db){
 const [locks,loans,guards,config]=await Promise.all([
  db.collection('libraryLoanLocksV1').get(),db.collection('libraryLoansV1').where('status','in',activeStatuses).get(),
  db.collection('loanGuardsV1').get(),cfg(db).get()
 ]);
 const byLoan=new Map(loans.docs.map(d=>[d.id,d.data()])),byLock=new Map(locks.docs.map(d=>[d.id,d.data()]));
 const expected=new Map(),actual=new Map();let invalid=0,missing=0,unexpected=0;
 for(const [id,row] of byLoan){
  if(!hex(id)||!safeId(row?.ownerUid)||!safeId(row?.bookId)||byLock.get(lockId(row.ownerUid,row.bookId))?.loanId!==id){invalid++;continue}
  if(!expected.has(row.ownerUid))expected.set(row.ownerUid,new Map());
  const owner=expected.get(row.ownerUid);
  if(owner.has(row.bookId)){invalid++;continue}
  owner.set(row.bookId,id);
 }
 for(const [id,row] of byLock){
  const loan=byLoan.get(row?.loanId);
  if(!loan||!safeId(loan.ownerUid)||!safeId(loan.bookId)||lockId(loan.ownerUid,loan.bookId)!==id)invalid++;
 }
 for(const snap of guards.docs)try{
  if(!safeId(snap.id))throw Error('Invalid guard owner');
  actual.set(snap.id,decodeGuard(snap));
 }catch{invalid++}
 for(const [uid,entries] of expected){
  const current=actual.get(uid)||new Map();
  for(const [bookId,id] of entries)if(current.get(bookId)!==id){if(current.has(bookId))unexpected++;else missing++}
  // Existing live copy must remain a real owned physical book. Never create
  // copies, rewrite loan history, or silently repair a broken reservation.
  const ids=[...entries.keys()];
  for(let i=0;i<ids.length;i+=50){
   const copies=await db.getAll(...ids.slice(i,i+50).map(id=>db.doc('users/'+uid+'/books/'+id)));
   invalid+=copies.filter(s=>!s.exists||!isPhysicalOwned(s.data())).length;
  }
  try{encodeGuard(entries)}catch{invalid++}
 }
 for(const [uid,entries] of actual)for(const [bookId] of entries)if(!expected.get(uid)?.has(bookId))unexpected++;
 return {expected,summary:{locks:byLock.size,activeLoans:byLoan.size,owners:expected.size,missing,unexpected,invalid,ready:config.data()?.version===1&&config.data()?.ready===true}};
}
async function verifyCoverage(db){
 const {summary}=await inspect(db);return summary;
}
async function reconcileEmulator(db,{projectId,writerVerified}){
 assert(process.env.FIRESTORE_EMULATOR_HOST&&projectId==='demo-ttc-subscriptions','Only the isolated demo emulator can reconcile in this development script.');
 assert(writerVerified===true,'New atomic writer verification required.');
 const checkMaintenance=async tx=>{
  const [m,c]=await Promise.all([tx.get(maintenance(db)),tx.get(cfg(db))]);
  assert(m.data()?.enabled===true,'Maintenance is required.');
  assert(c.data()?.ready!==true,'Already enabled. No reconciliation writes permitted.');
 };
 const initial=await inspect(db);
 assert(!initial.summary.invalid&&!initial.summary.unexpected,'Existing loans or guards are inconsistent. Manual review required.');
 for(const [uid,entries] of initial.expected){
  const pairs=[...entries];
  for(let i=0;i<pairs.length;i+=50){
   const selected=pairs.slice(i,i+50),ref=guardRef(db,uid);
   await db.runTransaction(async tx=>{
    await checkMaintenance(tx);
    const current=decodeGuard(await tx.get(ref));
    const records=await Promise.all(selected.map(async([bookId,id])=>{
     const [lock,loan,book]=await Promise.all([tx.get(db.doc('libraryLoanLocksV1/'+lockId(uid,bookId))),tx.get(db.doc('libraryLoansV1/'+id)),tx.get(db.doc('users/'+uid+'/books/'+bookId))]);
     assert(lock.data()?.loanId===id&&loan.data()?.ownerUid===uid&&loan.data()?.bookId===bookId&&activeStatuses.includes(loan.data()?.status)&&book.exists&&isPhysicalOwned(book.data()),'Loan changed during reconciliation. Rerun audit.');
     assert(!current.has(bookId)||current.get(bookId)===id,'Unexpected reservation index. Manual review required.');
     return [bookId,id];
    }));
    let changed=false;for(const [bookId,id] of records)if(!current.has(bookId)){current.set(bookId,id);changed=true;}
    if(changed)writeGuard(tx,ref,current);
   });
  }
 }
 const final=await verifyCoverage(db);
 assert(!final.invalid&&!final.unexpected&&!final.missing,'Coverage is incomplete. The readiness gate remains closed.');
 await db.runTransaction(async tx=>{
  await checkMaintenance(tx);tx.set(cfg(db),{version:1,ready:true});
 });
 return {...final,ready:true};
}
module.exports={verifyCoverage,reconcileEmulator};
if(require.main===module){
 (async()=>{
  const projectId=process.argv[3];
  assert(process.argv[2]==='--audit'&&['demo-ttc-subscriptions','thousandth-chapter-dev'].includes(projectId),'Use --audit <exact project>; no live write mode.');
  assert(projectId==='demo-ttc-subscriptions'?!!process.env.FIRESTORE_EMULATOR_HOST:!process.env.FIRESTORE_EMULATOR_HOST,'Project/emulator mismatch.');
  const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
  const app=initializeApp({projectId});
  try{const summary=await verifyCoverage(getFirestore(app));console.log(JSON.stringify(summary));if(summary.invalid||summary.unexpected||summary.missing)process.exitCode=1;}
  finally{await deleteApp(app)}
 })().catch(e=>{console.error(e.message);process.exitCode=1});
}
