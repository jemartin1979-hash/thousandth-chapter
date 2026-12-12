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
 const full=[735,'Lifetime Premium Account',false,false,'Private 734'];
 assert.deepEqual(state,{summaries:[full,[0,'Free Limited Account',false,false,null],full],storeCalls:0,unchanged:true});
 const plans=['monthly','annual','lifetime'].map(plan=>resolveSubscriptionAccess({source:'billing',
  store:'google-play',environment:'production',plan,paidThroughMs:Date.now()+86400000,revoked:false}));
 const labels=['Monthly Premium Account','Annual Premium Account','Lifetime Premium Account'];
 const badges=await page.evaluate(async plans=>{
  const native=Capacitor.isNativePlatform;
  const read=()=>{
   const badges=document.querySelectorAll('#testerPlan');
   if(badges.length!==1)throw Error('Expected one account badge');
   const badge=badges[0],rect=badge.getBoundingClientRect();
   if(!rect.height||rect.left<0||rect.right>innerWidth+1||badge.scrollWidth>badge.clientWidth+1)
    throw Error('Account label exceeds the phone width');
   return badge.textContent;
  };
  const mobile=[],offline=[],web=[];
  try{
   for(const access of plans){
    const uid='plan-'+access.plan;
    await signInPlan(uid,access);
    auth.currentUser.providerData=[{providerId:'password'}];
    go('more','account');mobile.push(read());
    mobileAccess=null;await openMobileLibrary(cloudUser,true);
    go('more','account');offline.push(read());
    Capacitor.isNativePlatform=()=>false;
    await requireWebSubscription(uid);
    go('more','account');web.push(read());
    const signedIn=auth.currentUser;
    auth.currentUser={uid:'another-account'};showBillingGrace();
    if(!document.querySelector('#testerPlan').hidden)throw Error('Stale account badge was retained');
    auth.currentUser=signedIn;Capacitor.isNativePlatform=native;
   }
   return {mobile,offline,web};
  }finally{Capacitor.isNativePlatform=native}
 },plans);
 assert.deepEqual(badges,{mobile:labels,offline:labels,web:labels});
 console.log('PASS: exact account plan labels on mobile, offline and web, with no stale account badge');
 console.log('PASS: 735-book tester upgrade, Free account isolation, no writes or store calls');
};
