'use strict';
const assert = require('node:assert/strict');
const {resolveSubscriptionAccess} = require('../functions/subscription-access');
const {selectGrant} = require('../functions-billing/ledger');

module.exports = async function testBillingGrace(page,store) {
 const now = Date.now(), deadline=now+172800000, renewal=now+2678400000;
 const status = (provider,grace) => {
  const order = {environment:'production',store:provider,plan:'monthly',revoked:false,checkedAt:now,
   ...(grace?{paidThroughMs:now-1,graceUntilMs:deadline}:{paidThroughMs:renewal})};
  return resolveSubscriptionAccess(selectGrant([order],now),now);
 };
 const other = store==='app-store'?'google-play':'app-store';
 const storeText = store==='app-store'?'App Store':'Google Play';
 const home = page.locator('#app>[data-billing-grace]');
 await page.evaluate(async({grace,other,paid,store,deadline})=>{
  const previous=TTCFirebaseModules.functions.httpsCallable;
  window.planReplies={grace,other,paid};
  window.nextAccess=grace;
  auth.currentUser.providerData=[{providerId:'password'}];
  window.accessReads=0;
  window.billingResult={receipts:[]};
  window.alert=message=>window.alerts.push(message);
  window.alerts=[];
  clearInterval(refreshTimer);
  Object.assign(billingOptions,{plan:'monthly',store,recurringStore:store,enabled:true,graceUntilMs:deadline,products:{}});
  TTCFirebaseModules.functions.httpsCallable=(region,name)=>{
   if(name!=='getSubscriptionAccess')return previous(region,name);
   return async()=>{
    accessReads++;
    if(window.accessFailure)throw Error('offline');
    if(window.blockCheck)await new Promise(resolve=>window.finishCheck=resolve);
    return {data:nextAccess};
   };
  };
  await openMobileLibrary(cloudUser);
  cloudReady=true;
  sdk.onSnapshot=()=>()=>{};
  sdk.collection=(base,...parts)=>parts.join('/');
  sdk.doc=(base,...parts)=>[...(typeof base==='string'?[base]:[]),...parts].join('/');
  window.savedTitle=null;
  window.original={id:'grace-book',title:'My book',author:'Reader',format:'Paperback',
   isbn:'9780306406157',owned:true,readings:[],added:'2026-11-01'};
  sdk.runTransaction=async(_,fn)=>fn({
   get:async key=>({exists:()=>true,data:()=>key.endsWith('grace-book')?structuredClone(original):structuredClone(cloudBase.settings)}),
   set:(key,item)=>{if(key.endsWith('grace-book'))savedTitle=item.title}
  });
  adopt({books:[structuredClone(original)],settings:defaults()});
  status(syncLabel());
  go('home');
 },{grace:status(store,true),other:status(other,true),paid:status(store,false),store,deadline});
 assert.equal(await home.isVisible(),true);
 assert.ok((await home.innerText()).includes(storeText));
 assert.equal((await home.innerText()).includes('before '),store==='app-store');
 assert.equal(await home.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=innerWidth+1),true);
 await home.locator('button').click();
 await page.waitForSelector('#manageSubscription');
 assert.ok((await page.locator('.billing-plans .billing-grace').innerText()).includes(storeText));
 assert.equal(await page.locator('[data-plan]').count(),0);
 await page.locator('#manageSubscription').click();
 assert.equal(await page.evaluate(()=>management),2);
 await page.evaluate(()=>{billingResult={receipts:[receiptEntry]}});
 await page.locator('#restorePurchases').click();
 await page.waitForFunction(()=>document.querySelector('[data-plan-status]')?.textContent.includes('payment issue'));
 assert.equal(await page.locator('#manageSubscription').isVisible(),true);
 assert.equal(await page.locator('[data-plan]').count(),0);
 await page.evaluate(async other=>{
  closeModal();
  Object.assign(billingOptions,{store:other,recurringStore:other});
  nextAccess=planReplies.other;
  await refreshMobileSubscription(true);
  go('more','account');
  status('Cloud sync unavailable · your saved library is available');
 },other);
 const otherText=store==='app-store'?'Google Play':'App Store';
 assert.ok((await page.locator('#app [data-billing-grace]').innerText()).includes(otherText));
 assert.equal(await page.evaluate(()=>{
  const signOut=document.getElementById('cloudLogout').getBoundingClientRect();
  const sync=document.getElementById('cloudStatus').getBoundingClientRect();
  return signOut.right<=innerWidth&&signOut.left>=sync.right&&signOut.height<60;
 }),true,'long sync text must leave Sign Out on screen');
 await page.locator('#premiumPlans').click();
 await page.waitForSelector('.billing-plans .billing-grace');
 assert.equal(await page.locator('[data-plan],#manageSubscription').count(),0,'never send a reader to a different store');
 assert.ok((await page.locator('[data-plan-status]').innerText()).includes(otherText));
 await page.evaluate(async()=>{
  closeModal();go('home');
  window.accessFailure=true;
  await refreshMobileSubscription(true);
  window.accessFailure=false;
 });
 assert.equal(await page.evaluate(()=>mobileAccess.paidThroughMs),deadline);
 assert.equal(await home.isVisible(),true);
 // The open editor and offline cache must survive a verified renewal.
 await page.evaluate(()=>editBook('grace-book',{},true));
 await page.fill('#f-title','Edited during grace');
 await page.evaluate(async()=>{
  nextAccess=planReplies.paid;
  await refreshMobileSubscription(true,()=>{throw Error('Unexpected reload')});
 });
 assert.equal(await page.locator('#f-title').inputValue(),'Edited during grace');
 assert.equal(await home.count(),0);
 assert.equal(await page.evaluate(async()=>(await deviceRecord('mobile-mode-v1:reader')).paidThroughMs),renewal);
 assert.equal(await page.evaluate(()=>mobileAccess.graceStore),null);
 // A save made on the old deadline may proceed only after server confirmation.
 await page.evaluate(()=>{mobileAccess.paidThroughMs=1;window.accessFailure=true});
 await page.locator('button[form="bookform"]').click();
 await page.waitForFunction(()=>!cloudBusy&&alerts.length>0);
 assert.equal(await page.locator('#f-title').inputValue(),'Edited during grace');
 assert.equal(await page.evaluate(()=>savedTitle),null);
 assert.ok(await page.evaluate(()=>alerts.some(m=>m.includes('Premium access'))));
 await page.evaluate(()=>{window.accessFailure=false;alerts.length=0});
 await page.locator('button[form="bookform"]').click();
 await page.waitForFunction(()=>!cloudBusy&&savedTitle==='Edited during grace');
 assert.equal(await page.evaluate(()=>mockOrders.length),3,'no additional orders during grace or recovery');
 // Account switches during an in-flight recheck must not change either plan.
 const stale=await page.evaluate(async()=>{
  if(modal.open)closeModal();
  const user=auth.currentUser,original=mobileAccess;
  window.blockCheck=true;
  nextAccess=planReplies.grace;
  const before=accessReads;
  const pending=Promise.all([updatePremiumDeadline(original),updatePremiumDeadline(original)]);
  for(let i=0;i<100&&!window.finishCheck;i++)await new Promise(res=>setTimeout(res,10));
  if(!window.finishCheck)throw Error('Missing access recheck');
  auth.currentUser={uid:'switched'};
  mobileAccess={owner:'switched',mode:'free'};
  window.finishCheck();await pending;
  const result=[mobileAccess.mode,original.paidThroughMs,accessReads-before];
  auth.currentUser=user;mobileAccess=original;window.blockCheck=false;
  return result;
 });
 assert.deepEqual(stale,['free',renewal,1]);
 // Check web notices, dismissal and no cross-account rendering.
 const web=await page.evaluate(async()=>{
  if(modal.open)closeModal();
  go('home');
  const native=Capacitor.isNativePlatform;
  Capacitor.isNativePlatform=()=>false;
  nextAccess=planReplies.grace;
  await requireWebSubscription('reader');
  const notice=()=>document.querySelector('[data-billing-grace]');
  const visible=!!notice()&&!notice().querySelector('button');
  auth.currentUser={uid:'other'};
  showBillingGrace();
  const hidden=!notice();
  auth.currentUser=cloudUser;nextAccess=planReplies.paid;
  await requireWebSubscription('reader');
  Capacitor.isNativePlatform=native;
  return [visible,hidden,!notice()];
 });
 assert.deepEqual(web,[true,true,true]);
 console.log('PASS: '+store+' payment notice, correct store, web, renewal, offline cutoff and unsaved editor recovery');
};
