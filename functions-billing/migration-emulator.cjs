'use strict';
const assert = require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
// This process uses a fictional pinned owner. Keep real user identities out
// of both the sample data and assertion output. Load policy modules afterwards.
const OWNER_UID='owner-fixture', OWNER_EMAIL='owner@example.test';
Object.assign(require('../functions-push/beta-owner'),{OWNER_UID,OWNERS_EMAIL:email=>email===OWNER_EMAIL});
const {inventory,verifyCoverage}=require('../scripts/inspect-library-coverage.cjs');
const {betaCheck,preflight}=require('./tester-migration.cjs');
const {ledger}=require('./ledger');
const {subscriptionAccessReader}=require('../functions/subscription-access');

async function simulate(){
  if(!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required');
  const app=initializeApp({projectId:'demo-ttc-subscriptions'});
  try{
    const db=getFirestore(app),records=ledger(db),access=subscriptionAccessReader(db);
    const ids=[OWNER_UID,'reader1','reader2','reader3','empty1','empty2'];
    const auth={getUser:async uid=>({uid,email:uid===OWNER_UID?OWNER_EMAIL:uid+'@example.test',emailVerified:true})};
    const roster=uid=>db.doc('betaTesterRoster/'+uid+'@example.test');
    for (const uid of ids) {
      const {email}=await auth.getUser(uid);
      await db.doc('approvedUsers/'+uid).set({enabled:true,email});
      if(uid==='reader3')await db.doc('invitations/'+email).set({email,createdBy:OWNER_UID,acceptedUid:uid,status:'accepted'});
      else if(uid!==OWNER_UID)await roster(uid).set({email,approvedBy:OWNER_UID,claimedUid:uid,status:'claimed'});
      if(!uid.startsWith('empty'))await db.doc('users/'+uid+'/books/original').set({notes:'Private',signed:true});
    }
    const books=db.collection('users/reader1/books');
    for(let start=1;start<735;start+=200){
      const batch=db.batch();
      for(let i=start;i<Math.min(735,start+200);i++)batch.set(books.doc('book'+i),{title:'Item '+i,owned:true});
      await batch.commit();
    }
    const revisions=async()=> (await books.get()).docs.map(doc=>[doc.id,doc.updateTime.seconds,doc.updateTime.nanoseconds]);
    const pre=await inventory(db);
    assert.equal(pre.withBooksNoRecord,4);
    assert.throws(()=>verifyCoverage(pre),/access/);
    const before=await revisions();
    assert.equal(before.length,735);
    const {summary,selected}=await preflight(db,auth,'with-books');
    assert.deepEqual(summary,{approved:6,ready:0,eligible:4,free:2,review:0});
    assert.equal((await preflight(db,auth,'all-selected')).summary.eligible,6);
    assert.equal((await db.collection('subscriptionEntitlements').get()).empty,true);
    assert.throws(()=>betaCheck(db,{uid:OWNER_UID,email:'other@example.test',emailVerified:true},'with-books'),/Owner/);
    const grant=async uid=>records.setTester(uid,true,betaCheck(db,await auth.getUser(uid),'with-books'));
    await assert.rejects(grant('empty1'),/Existing cloud library/);
    await roster('reader1').update({status:'removed'});
    await assert.rejects(grant('reader1'),/No matching/);
    await roster('reader1').update({status:'claimed'});
    for(const uid of selected)await grant(uid);
    assert.deepEqual((await preflight(db,auth,'with-books')).summary,{approved:6,ready:4,eligible:0,free:2,review:0});
    verifyCoverage(await inventory(db));
    for(const uid of ids){
      const row=await access(uid),isTester=!uid.startsWith('empty');
      assert.equal(row.canUseWeb,isTester);
      assert.equal(row.betaTester===true,isTester);
      assert.equal(row.mobileLibrary,isTester?'premium':'free');
    }
    assert.deepEqual(await revisions(),before);
    await records.setTester('reader1',false);
    const revoked=await inventory(db);
    assert.throws(()=>verifyCoverage(revoked),/access/);
    await assert.rejects(grant('reader1'),/Previous billing/);
    assert.equal((await access('reader1')).canUseWeb,false);
    assert.deepEqual(await revisions(),before);
    console.log('PASS: six simulated accounts, owner verification, withdrawn approvals, no duplicated grants or book rewrites');
  }finally{await deleteApp(app)}
}
simulate().catch(err=>{console.error(err.message);process.exitCode=1});
