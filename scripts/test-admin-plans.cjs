'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {initializeApp, deleteApp} = require('firebase-admin/app');
const {getFirestore, FieldPath, FieldValue} = require('firebase-admin/firestore');
const {initializeTestEnvironment, assertFails, assertSucceeds} = require('@firebase/rules-unit-testing');
const {doc, getDocFromServer} = require('firebase/firestore');
const {OWNER_UID} = require('../functions-push/beta-owner');
const {betaService} = require('../functions-push/beta');
const {termEnd} = require('../functions-push/admin-plans');
const {ledger, selectGrant} = require('../functions-billing/ledger');
const {resolveSubscriptionAccess,subscriptionAccessReader} = require('../functions/subscription-access');
const {expiredLibrary} = require('../functions/expired-library');

assert.match(process.env.FIRESTORE_EMULATOR_HOST || '',/^(127\.0\.0\.1|localhost):\d+$/);
const projectId = 'demo-ttc-subscriptions';
const app = initializeApp({projectId});
const db = getFirestore(app), records = ledger(db);
const ownerEmail = 'jemartin1979@gmail.com';
const session = {uid:OWNER_UID,token:{email:ownerEmail,email_verified:true,auth_time:1800000000}};
const email = uid=>uid===OWNER_UID ? ownerEmail : uid+'@example.test';
const auth = {getUser:async uid=>({uid,email:email(uid),emailVerified:uid!=='unverified',disabled:uid==='locked',
  tokensValidAfterTime:'2024-01-01T00:00:00Z'})};
auth.getUsers=async ids=>({users:await Promise.all(ids.map(({uid})=>auth.getUser(uid))),notFound:[]});
const service = betaService({db,auth,fail:(code,msg)=>{throw Object.assign(Error(msg),{code})},
  timestamp:()=>FieldValue.serverTimestamp(), documentId:()=>FieldPath.documentId()});
const call = (data, auth=session)=>service({auth,data});
const members = async()=> (await call({action:'members'})).members;
const details = async uid=>(await members()).find(m=>m.uid===uid).subscription;
const request = async(uid,plan)=>({action:'setMemberPlan',uid,plan,email:email(uid),revision:(await details(uid)).revision});
const counts = ()=>call({action:'planCounts'});
const data = async path=>(await db.doc(path).get()).data();

async function main(){
  const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.subscriptions.rules','utf8')}});
  try {
    await env.clearFirestore();
    const prior = {title:'Saved Book', journal:[{minutes:12}]};
    const prefs = {userProfile:{firstName:'Test',lastName:'Reader',photo:'data:image/jpeg;base64,AAAA'},privateNotes:'hidden'};
    const uid='active', grantPath='subscriptionEntitlements/'+uid;
    const book='users/active/books/b1', profile='users/active/preferences/library';
    const batch=db.batch();
    for (const id of [OWNER_UID,uid,'disabled','store','unverified','locked','conflict','newuser','expired'])
      batch.set(db.doc('approvedUsers/'+id),{enabled:id!=='disabled',email:email(id)});
    for(let i=0;i<205;i++)batch.set(db.doc('approvedUsers/z'+i),{enabled:true,...(i===204?{}:{email:email('z'+i)})});
    batch.set(db.doc(book),prior);
    for(let i=1;i<=72;i++)batch.set(db.doc('users/active/books/book'+i),{added:String(i).padStart(3,'0'),title:'Saved '+i});
    batch.set(db.doc(profile),prefs);
    const paid={funding:'paid',source:'billing',environment:'production',store:'google-play',plan:'monthly',revoked:false,paidThroughMs:Date.now()+3600000};
    batch.set(db.doc('subscriptionEntitlements/store'),paid);
    batch.set(db.doc('subscriptionEntitlements/expired'),{...paid,plan:'annual',paidThroughMs:1});
    batch.set(db.doc('billingPurchases/external'),{uid:'conflict',...paid});
    await batch.commit();
    await records.setTester(uid,true,async()=>{});
    await records.setTester(OWNER_UID,true,async()=>{});
    const reader=env.authenticatedContext(uid,{email:email(uid),email_verified:true}).firestore();
    const readBook=()=>getDocFromServer(doc(reader,book));
    await assertSucceeds(readBook());
    assert.equal((await members()).length,50);
    assert.deepEqual(await counts(),{betaTester:0,lifetime:2,monthly:1,annual:0,free:210});
    const report=await call({action:'membershipReport'});
    assert.equal(report.levels.lifetime.complimentary,2);
    assert.equal(report.levels.lifetime.paid,0);
    assert.equal(report.levels.monthly.paid,1);
    assert.equal(report.levels.free.free,210);
    assert.equal(report.foundingSold,0);
    assert.equal(report.membershipMembersVersion,1);
    assert.equal(report.membershipMembers.length,213);
    assert.equal(new Set(report.membershipMembers.map(m=>m.uid)).size,213);
    assert.equal(report.membershipMembers.some(m=>m.uid==='disabled'),false);
    assert.deepEqual(report.membershipMembers.find(m=>m.uid==='z204'),{uid:'z204',email:email('z204'),level:'free',funding:'free'});
    assert.equal(report.membershipMembers.find(m=>m.uid==='store').funding,'paid');
    assert.equal(report.membershipMembers.find(m=>m.uid===uid).funding,'complimentary');
    for(const [level,groups] of Object.entries(report.levels))for(const [funding,count] of Object.entries(groups)){
      assert.equal(report.membershipMembers.filter(m=>m.level===level&&m.funding===funding).length,count);
    }
    assert(report.membershipMembers.every(m=>Object.keys(m).sort().join(',')==='email,funding,level,uid'));
    assert.deepEqual((await members()).find(m=>m.uid===uid).profile,prefs.userProfile);
    assert.equal((await details('expired')).archive,'annual');
    const update=await request(uid,'monthly');
    for(const action of [update,{action:'membershipReport'},{action:'planCounts'},{action:'members'}]){
      await assert.rejects(call(action,{...session,uid}),{code:'permission-denied'});
      await assert.rejects(call(action,{...session,token:{...session.token,auth_time:1}}),{code:'permission-denied'});
    }
    for(const bad of [{plan:'unknown'},{plan:'lifetime'},{uid:OWNER_UID},{uid:'bad/uid'},{email:email('other')},
      {paidThroughMs:9999999999999},{revision:null},{store:'app-store'}])await assert.rejects(call({...update,...bad}));
    for(const id of ['store','disabled','locked','unverified','conflict','expired']){
      const bad=await request(id,'lifetime');
      await assert.rejects(call({...bad,revision:bad.revision||update.revision}));
    }
    assert.equal((await db.collection('ownerPlanHistory').get()).size,0);
    const initial=await data(grantPath);
    await db.doc('approvedUsers/active').update({enabled:false});
    await assert.rejects(call(update));
    await db.doc('approvedUsers/active').update({enabled:true});
    await assert.rejects(call(update));
    assert.deepEqual(await data(grantPath),initial);
    const fresh=await request(uid,'monthly');
    await call(fresh);
    await assert.rejects(call(fresh));
    assert.equal((await details(uid)).plan,'monthly');
    const monthly=await data(grantPath);
    assert.equal(resolveSubscriptionAccess(monthly).betaTester,undefined);
    assert.equal(resolveSubscriptionAccess(monthly,monthly.paidThroughMs).archive.plan,'monthly');
    await assertSucceeds(readBook());
    const ledgerRow=(await db.collection('billingPurchases').where('uid','==',uid).get()).docs[0].data();
    assert.deepEqual(selectGrant([ledgerRow],Date.now()),monthly);
    await call(await request(uid,'annual'));
    const annual=await data(grantPath);
    assert.equal(resolveSubscriptionAccess(annual,annual.paidThroughMs).mobileLibrary,'annual-read-only');
    await assertSucceeds(readBook());
    const stale=await request(uid,'free');
    await call(stale);
    await assertFails(readBook());
    assert.equal((await details(uid)).plan,'free');
    assert.equal((await counts()).free,211);
    const free=await data(grantPath), view=resolveSubscriptionAccess(free);
    assert.equal(view.canUseWeb,false);
    assert.equal(view.mobileLibrary,'free');
    assert.equal(view.canExportFullCollectionCsv,true);
    assert.equal(resolveSubscriptionAccess({...free,store:'app-store'}).archive,null);
    assert.equal(resolveSubscriptionAccess({...free,ownerAssigned:false}).archive,null);
    const read=expiredLibrary({db,FieldPath,readAccess:subscriptionAccessReader(db),
      reject:(code,msg)=>{throw Object.assign(Error(msg),{code})}});
    const page=(purpose,cursor)=>read({auth:{uid,token:{email_verified:true}},data:{...view.archive,purpose,cursor,freeVersion:2}});
    const limited=await page('view');
    assert.equal(limited.books.length,25);
    assert.equal(limited.books[0].title,prior.title);
    assert.equal(limited.books[19].title,'Saved 19');
    const csv=await page('csv'), csv2=await page('csv',csv.next);
    assert.equal(csv.books.length+csv2.books.length,73);
    assert.equal(csv2.next,null);
    assert.deepEqual(await data(book),prior);
    assert.deepEqual(await data(profile),prefs);
    assert.deepEqual(await data('approvedUsers/'+uid),{enabled:true,email:email(uid)});
    await call(await request(uid,'lifetime'));
    assert.deepEqual((await assertSucceeds(readBook())).data(),prior);
    await assert.rejects(page('csv'),{code:'permission-denied'});
    assert.equal((await db.collection('users/active/books').get()).size,73);
    console.log('PASS owner Free downgrade shows first 25 books, exports 73 CSV records, restores 73 cloud books and blocks stale archive requests');
    assert.deepEqual(await data(profile),prefs);
    await call(await request('newuser','annual'));
    assert.deepEqual(await counts(),{betaTester:0,lifetime:2,monthly:1,annual:1,free:209});
    assert.equal((await db.collection('ownerPlanHistory').get()).size,5);
    assert.deepEqual(await data('subscriptionEntitlements/store'),paid);
    assert.equal((await details(OWNER_UID)).revision,null);
    assert.equal(termEnd('annual',Date.UTC(2024,1,29,18)),Date.UTC(2025,1,28,18));
    assert.equal(termEnd('monthly',Date.UTC(2026,0,31,22)),Date.UTC(2026,1,28,22));
    console.log('PASS owner authorization, plan counts across 213 enabled accounts, stale edits, billing protections, audit, expiration and book/profile retention');
  } finally {await env.cleanup()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>deleteApp(app));
