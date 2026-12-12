'use strict';
const assert=require('node:assert/strict');
const {resolveSubscriptionAccess}=require('../functions/subscription-access');

module.exports=async function checkTesterUpgrade(page){
 const tester=resolveSubscriptionAccess({source:'billing',store:'ttc-beta',environment:'production',
   plan:'lifetime',revoked:false,paidThroughMs:null});
 const free={...resolveSubscriptionAccess(null),savedIsbnScans:0};
 assert.equal(tester.betaTester,true);
 const state=await page.evaluate(async({tester,free})=>{
  if(modal.open)closeModal();
  sdk.onSnapshot=()=>()=>{};
  const owners=['existing-reader','empty-reader'];
  const root='users/'+owners[0]+'/books/';
  for(let i=0;i<735;i++)mem.set(root+'b'+i,{title:'Shelf '+i,author:'Reader',owned:true,
   rating:4,signed:i===734,notes:'Private '+i,readings:[{started:'2026-02-02'}]});
  const before=JSON.stringify([...mem]),writes=commits;
  let storeCalls=0;
  const called=async()=>{storeCalls++;return {receipts:[]}};
  Capacitor.Plugins.TTCBilling={products:called,purchase:called,restore:called,addListener:called};
  const summaries=[];
  for(const [owner,plan] of [[owners[0],tester],[owners[1],free],[owners[0],tester]]){
   await signInPlan(owner,plan);
   auth.currentUser.providerData=[{providerId:'password'}];
   go('more','account');
   await openPremiumPlans();
   await recoverMobilePurchases(owner);
   summaries.push([books.length,document.querySelector('#testerPlan')?.textContent,
    !!document.querySelector('#premiumPlans,#restorePurchases,[data-plan]'),modal.open,
    books.find(b=>b.id==='b734')?.notes||null]);
  }
  return {summaries,storeCalls,unchanged:writes===commits&&JSON.stringify([...mem])===before};
 },{tester,free});
 const full=[735,'Lifetime Premium · Beta Tester',false,false,'Private 734'];
 assert.deepEqual(state,{summaries:[full,[0,'Free',false,false,null],full],storeCalls:0,unchanged:true});
 console.log('PASS: 735-book tester upgrade, Free account isolation, no writes or store calls');
};
