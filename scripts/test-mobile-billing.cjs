'use strict';
const assert = require('node:assert/strict');
const { catalog, accountToken } = require('../functions-billing/stores');
module.exports = async function testMobileBilling(page) {
 const click = s=>page.locator(s).click();
 const wait = fn=>page.waitForFunction(fn);
 const status = message=>page.waitForFunction(text=>document.querySelector('[data-plan-status]')?.textContent.includes(text),message);
 const store = await page.evaluate(()=>isIOSNative()?'app-store':'google-play');
 const [monthly,annual,lifetime] = Object.keys(catalog);
 const token = accountToken('reader');
 await page.evaluate(({catalog,token,store})=>{
  window.mockOrders=[];window.verifiedOrders=[];window.finished=[];window.management=0;
  window.billingOptions={products:catalog,accountToken:token,enabled:true,sandbox:false,
    termsUrl:'https://thethousandthchapter.com/terms',privacyUrl:'https://thethousandthchapter.com/privacy'};
  const ids=Object.keys(catalog);
  window.billingResult={pending:true};
  window.receiptEntry={store,productId:ids[0],token:store==='app-store'?'7777777':'play-test-order'};
  Capacitor.Plugins.TTCBilling={
   products:async()=>({prices:{[ids[0]]:'€4.49',[ids[1]]:'€42.49',[ids[2]]:'€109.99'}}),
   purchase:async options=>{mockOrders.push(options);return billingResult},
   restore:async({interactive})=>{window.interactive=interactive;return billingResult},
   finish:async({token})=>finished.push(token),
   manage:async()=>{management++}
  };
  const original=TTCFirebaseModules.functions.httpsCallable;
  TTCFirebaseModules.functions.httpsCallable=(region,name)=>{
   if(name==='getBillingOptions')return async()=>({data:billingOptions});
   if(name==='verifyStorePurchase')return async request=>{
    verifiedOrders.push(request);
    if(window.failBilling)throw Error('Verification unavailable.');
    return {data:{verified:true,active:!billingOptions.sandbox,sandbox:billingOptions.sandbox}};
   };
   return original(region,name);
  };
  go('more','account');
 },{catalog,token,store});
 await click('#premiumPlans');
 await wait(()=>document.querySelectorAll('[data-plan]').length===3);
 assert.deepEqual(await page.locator('[data-plan]').evaluateAll(nodes=>nodes.map(b=>[...b.children].map(s=>s.textContent).join(' · '))),[
  'Monthly Premium · €4.49 / Month','Annual Premium · €42.49 / Year','Lifetime Premium · €109.99 Once']);
 assert.equal(await page.locator('.billing-plans a').count(),2);
 assert.equal(await page.evaluate(()=>{
  modal.scrollTop=modal.scrollHeight;
  const head=modal.querySelector('.org-shell-heading button').getBoundingClientRect();
  return head.top>=0&&head.bottom<innerHeight&&modal.scrollWidth<=modal.clientWidth+1;
 }),true);
 await click('[data-plan="annual"]');await status('pending');
 assert.deepEqual(await page.evaluate(()=>mockOrders),[{productId:annual,accountToken:token,price:'€42.49'}]);
 await page.evaluate(()=>{billingResult={cancelled:true}});
 await click('[data-plan="lifetime"]');await status('canceled');
 assert.equal(await page.evaluate(()=>mockOrders[1].productId),lifetime);
 assert.equal(await page.evaluate(()=>verifiedOrders.length),0);
 await page.evaluate(()=>{window.failBilling=true;billingResult={receipts:[receiptEntry]}});
 await click('[data-plan="monthly"]');await status('Unable to confirm');
 assert.equal(await page.evaluate(()=>finished.length),0);
 await page.evaluate(()=>{failBilling=false;billingOptions.sandbox=true});
 await click('#restorePurchases');await status('Test purchase verified');
 assert.equal(await page.evaluate(()=>freeMobile()&&interactive),true);
 assert.equal(await page.locator('#openPremium').count(),0);
 await page.evaluate(async()=>{
  closeModal();
  window.confirm=text=>{window.testNotice=text;return false};
  await openPremiumPlans();
 });
 await click('[data-plan="monthly"]');await status('canceled');
 assert.match(await page.evaluate(()=>window.testNotice),store==='google-play'?/test card/:/sandbox account/);
 assert.equal(await page.evaluate(()=>mockOrders.length),3,'declining the test prompt must never open checkout');
 await page.evaluate(()=>{billingOptions.sandbox=false;window.confirm=()=>true});
 await click('#restorePurchases');await wait(()=>document.querySelector('#openPremium'));
 assert.deepEqual(await page.evaluate(()=>verifiedOrders.at(-1)),{store,productId:monthly,token:store==='app-store'?'7777777':'play-test-order'});
 assert.equal(await page.evaluate(()=>finished.length),store==='app-store'?2:0);
 assert.equal(await page.evaluate(()=>freeMobile()),true,'only authoritative reopen may activate cloud access');
 assert.equal(await page.evaluate(()=>mockOrders.length),3,'restore may never trigger a new order');
 await page.evaluate(async store=>{
  closeModal();
  await recoverMobilePurchases('reader');
  mobileAccess={owner:'reader',mode:'premium',paidThroughMs:Date.now()+999999};
  Object.assign(billingOptions,{plan:'monthly',store,recurringStore:store,products:{}});
  await openPremiumPlans();
 },store);
 assert.equal(await page.evaluate(()=>interactive),false);
 assert.equal(await page.locator('[data-plan]').count(),0);
 await click('#manageSubscription');assert.equal(await page.evaluate(()=>management),1);
 await page.evaluate(async()=>{
  closeModal();
  Object.assign(billingOptions,{plan:'lifetime',store:'ttc-beta',recurringStore:null});
  await openPremiumPlans();
 });
 assert.match(await page.locator('[data-plan-summary]').innerText(),/Lifetime Premium · Beta Tester/);
 assert.equal(await page.locator('[data-plan],#manageSubscription').count(),0);
 await page.evaluate(async()=>{
  closeModal();
  mobileAccess={owner:'reader',mode:'free'};
  Object.assign(billingOptions,{plan:null,store:null,enabled:false});
  await openPremiumPlans();
 });
 await status('unavailable');
 assert.equal(await page.locator('[data-plan],#restorePurchases').count(),0);
 const switched=await page.evaluate(async()=>{
  closeModal();
  const user=auth.currentUser;
  auth.currentUser={uid:'different'};
  try{await verifyMobilePurchases('reader',billingBridge(),billingResult);return false}
  catch{return true}
  finally{auth.currentUser=user}
 });
 assert.equal(switched,true);
 await require('./test-billing-grace.cjs')(page,store);
 console.log('PASS: '+store+' localized plans, cancellation, pending payment, retry, restore, management and tester access');
};
