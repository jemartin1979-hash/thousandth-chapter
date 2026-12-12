'use strict';
// Exercise the built admin UI against the actual beta service and local Firestore.
// Only the Firebase Auth session and the callable transport are substituted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium,webkit} = require('playwright');
const {initializeApp,deleteApp} = require('firebase-admin/app');
const {getFirestore,FieldPath,FieldValue} = require('firebase-admin/firestore');
const {OWNER_UID} = require('../functions-push/beta-owner');
const {betaService} = require('../functions-push/beta');
const {ledger} = require('../functions-billing/ledger');
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d+$/);
const app = initializeApp({projectId:'demo-ttc-subscriptions'});
const db=getFirestore(app);
const email=uid=>uid===OWNER_UID?'jemartin1979@gmail.com':uid+'@example.test';
const session={uid:OWNER_UID,token:{email:email(OWNER_UID),email_verified:true,auth_time:1800000000}};
const auth={getUser:async uid=>({uid,email:email(uid),emailVerified:true,tokensValidAfterTime:'2024-01-01T00:00:00Z'})};
const service=betaService({db,auth,fail:(code,message)=>{throw Object.assign(Error(message),{code})},
  timestamp:()=>FieldValue.serverTimestamp(),documentId:()=>FieldPath.documentId()});
const source=fs.readFileSync('client/dist/app.js','utf8');
const slice=(start,end)=>source.slice(source.indexOf('function '+start+'('),source.indexOf('function '+end+'('));
const admin=source.slice(source.indexOf('function createFeatureAvailabilityRuntime('),source.indexOf('const featureAvailabilityViews='))+
  slice('profilePhotoValid','resizeProfilePhoto')+
  source.slice(source.indexOf('function bindFeatureAvailabilityAdmin('),source.indexOf('async function accountEmail('));

async function check(engine){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width:360,height:760}});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<!doctype html><html><body><main id="app"></main></body></html>');
    await page.addStyleTag({path:'client/dist/style.css'});
    const photo=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=c.height=160;
      const ctx=c.getContext('2d');ctx.fillStyle='#6b4679';ctx.fillRect(0,0,160,160);
      return c.toDataURL('image/jpeg',.80);
    });
    const profile={userProfile:{firstName:'Avery',lastName:'Reader',photo},privateNotes:'excluded'};
    const settings=db.doc('users/reader/preferences/library');
    const book=db.doc('users/reader/books/one');
    await settings.set(profile);await book.set({title:'Saved Book',readings:[{started:'2026-01-01'}]});
    const before=(await book.get()).updateTime;
    await page.exposeFunction('adminCall',async data=>{
      const result=await service({auth:session,data});
      assert.doesNotMatch(JSON.stringify(result),/excluded|Saved Book|readings/);
      return JSON.parse(JSON.stringify(result));
    });
    await page.addScriptTag({content:`
      const user=${JSON.stringify({uid:OWNER_UID,email:email(OWNER_UID),emailVerified:true})};
      const cloudUser=user,auth={currentUser:user},sdk={getApp:()=>({})};
      const $=s=>document.querySelector(s),normalizedEmail=s=>s.toLowerCase();
      async function firebaseModule(){return {getFunctions:()=>({}),httpsCallable:(_,name)=>async data=>{
        if(name!=='betaAdministration')throw Error('Unexpected callable');
        return {data:await window.adminCall(data)};
      }}}
      ${admin}
      invitationPanel();
    `});
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>document.querySelector('#app > .card')._loadBeta());
    const account=page.locator('[data-members] .card').filter({hasText:'Avery Reader'});
    assert.equal(await account.count(),1);
    await account.locator('img').evaluate(img=>img.decode());
    assert.equal(await account.locator('img').getAttribute('src'),photo);
    assert.equal(await page.locator('[data-members] select').count(),1);
    assert.match(await page.locator('[data-plan-counts]').innerText(),/Free Accounts · 0 of 2 enabled/);
    const choose=account.locator('[data-change-plan]');
    const submit=account.getByRole('button',{name:'Update Plan'});
    const history=(await db.collection('ownerPlanHistory').get()).size;
    for(const plan of ['annual','monthly','free','lifetime']){
      await choose.selectOption(plan);
      page.once('dialog',async dialog=>{
        assert.ok(dialog.message().includes(email('reader')));
        await dialog.accept();
      });
      await submit.click();
      await page.waitForFunction(plan=>document.querySelector('[data-change-plan]')?.dataset.changePlan===plan&&
        document.querySelector('[data-status]').textContent.includes('Plan updated'),plan);
      const grant=(await db.doc('subscriptionEntitlements/reader').get()).data();
      assert.equal(grant.revoked,plan==='free');
      if(plan!=='free')assert.equal(grant.plan,plan);
      assert.ok((await page.locator('[data-plan-counts]').innerText()).includes('Free Accounts · '+(plan==='free'?1:0)+' of 2 enabled'));
    }
    assert.equal((await db.collection('ownerPlanHistory').get()).size,history+4);
    assert.deepEqual((await settings.get()).data(),profile);
    assert.ok((await book.get()).updateTime.isEqual(before));
    assert.equal((await db.doc('approvedUsers/reader').get()).data().enabled,true);
    assert.deepEqual(errors,[]);
    console.log('PASS integrated '+engine.name()+': saved JPEG and name, four confirmed plan changes, Free counts, history, unchanged book and profile');
  }finally{await browser.close()}
}
(async()=>{
  assert.equal((await db.collection('approvedUsers').get()).size,0,'Use a fresh isolated emulator');
  for(const uid of [OWNER_UID,'reader','disabled']){
    await db.doc('approvedUsers/'+uid).set({enabled:uid!=='disabled',email:email(uid)});
    if(uid!=='disabled')await ledger(db).setTester(uid,true,async()=>{});
  }
  await check(chromium);await check(webkit);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>deleteApp(app));
