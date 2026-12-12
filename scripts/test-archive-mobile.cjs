'use strict';
const assert=require('node:assert/strict');
const {resolveSubscriptionAccess}=require('../functions/subscription-access');

module.exports=async function checkArchive(page){
 const click=s=>page.locator(s).click();
 const wait=fn=>page.waitForFunction(fn);
 const grant=plan=>resolveSubscriptionAccess({store:'app-store',environment:'production',revoked:false,plan,paidThroughMs:100},101);
 const monthly={...grant('monthly'),savedIsbnScans:4},annual=grant('annual'),premium=grant('lifetime');
 await page.evaluate(async({monthly,annual,premium})=>{
  window.plans={monthly,annual,premium};
  window.plan=monthly;window.calls=[];window.files=[];window.alerts=[];
  window.rows=Array.from({length:73},(_,i)=>({
   id:'doc'+i,title:'Retained copy '+i,author:'Author',isbn:'9780306406157',format:'Paperback',owned:true,
   added:new Date(1000*i).toISOString(),readings:[{started:'2024-01-02',finished:'2024-02-03'}],price:10,
   notes:i===70?' =FORMULA("marked")':'Personal notes',
  }));
  window.TTCInsuranceExports={saveFile:async(name,data,type,{current})=>{
   if(!current())throw Error('Account changed');
   files.push({name,data,type});
  }};
  TTCFirebaseModules.firestore.getDocFromServer=async path=>{
   if(!path.startsWith('approvedUsers/'))throw Error('Cloud sync during expired access');
   return {exists:()=>true,data:()=>({enabled:true})};
  };
  TTCFirebaseModules.functions.httpsCallable=(_,name)=>async data=>{
   if(name==='getSubscriptionAccess')return {data:plan};
   if(name!=='getExpiredLibraryPage')throw Error('Unexpected cloud call '+name);
   calls.push(data);
   if(data.plan!==plan.archive.plan||data.endedAtMs!==plan.archive.endedAtMs||data.uid)throw Error('Wrong archive');
   const source=data.plan==='monthly'&&data.purpose==='view'?rows.slice(0,20):rows;
   const start=data.cursor?source.findIndex(b=>b.id===data.cursor)+1:0;
   if(data.cursor&&window.failPage)throw Error('Interrupted download');
   if(data.cursor&&window.switchUser){auth.currentUser={uid:'different'};cloudUser=auth.currentUser}
   const items=source.slice(start,start+17);
   return {data:{...plan.archive,purpose:data.purpose,books:structuredClone(items),
    next:start+items.length<source.length?items.at(-1).id:null}};
  };
  window.enterPlan=async(uid,which)=>{
   plan=plans[which];
   const user={uid,emailVerified:true,email:uid+'@example.test'};
   auth.currentUser=user;await notifyAuth(user);
  };
  // An earlier Free library and a stale Premium cache must survive separately.
  await freeRecord('former',()=>({revision:5,used:2,books:[{id:'old-free'}],settings:defaults(),receipt:scanReceipt()}));
  await offlineRecord('former',r=>({...r,snapshot:{settings:defaults(),books:[{id:'cached'}]},pending:[{id:'pending'}]}));
  await enterPlan('former','monthly');
 },{monthly,annual,premium});
 assert.deepEqual(await page.evaluate(()=>[freeMobile(),books.length,books[0].id,books.at(-1).id,mobileAccess.used]),[true,20,'doc0','doc19',4]);
 await click('[data-tab="library"]');await click('[data-book="doc0"]');await click('#editDetails');
 await page.fill('#f-title','Edited, "first" copy');await click('button[form="bookform"]');
 await wait(()=>!cloudBusy&&!modal.dataset.bookEditor);
 await page.evaluate(()=>{closeModal();go('more','backup')});
 await click('#csv');await wait(()=>files.length===1);
 assert.equal(await page.evaluate(()=>files[0].data.split('\r\n').length),21);
 await click('#fullArchiveCsv');await wait(()=>files.length===2);
 const output=await page.evaluate(()=>files[1]);
 assert.equal(output.type,'text/csv');
 assert.equal(output.data.split('\r\n').length,74);
 assert.ok(output.data.includes('"Edited, ""first"" copy"'));
 assert.ok(output.data.includes('Retained copy 72'));
 assert.ok(output.data.includes("' =FORMULA("));
 assert.ok(output.data.includes('2024-02-03'));
 assert.deepEqual(await page.evaluate(async()=>{
  const state=await offlineRecord('former'),original=await freeRecord('former',undefined,null);
  return [state.snapshot.books[0].id,state.pending[0].id,original.books[0].id,rows[0].title];
 }),['cached','pending','old-free','Retained copy 0']);
 await page.evaluate(()=>{window.failPage=true});
 await click('#fullArchiveCsv');await wait(()=>alerts.length>0);
 assert.match(await page.evaluate(()=>alerts.pop()),/Interrupted download/);
 assert.equal(await page.evaluate(()=>files.length),2);
 await page.evaluate(async()=>{failPage=false;calls=[];await enterPlan('former','monthly')});
 assert.deepEqual(await page.evaluate(()=>[calls.length,books.length,books[0].title]),[0,20,'Edited, "first" copy']);
 await page.evaluate(async()=>{await openMobileLibrary(cloudUser,true)});
 assert.equal(await page.evaluate(()=>books[0].title),'Edited, "first" copy');
 // Annual access must never show partial results on a slow or failed page.
 await page.evaluate(async()=>{failPage=true;await enterPlan('annual','annual')});
 assert.equal(await page.evaluate(()=>books.length),0);
 assert.equal(await page.evaluate(()=>readOnlyArchive()),false);
 await page.evaluate(async()=>{failPage=false;await enterPlan('annual','annual')});
 assert.equal(await page.evaluate(()=>books.length),73);
 assert.equal(await page.locator('#results [data-book]').count(),25);
 assert.equal(await page.locator('#nav [data-tab],#openBookshelf,#openLending').count(),0);
 assert.match(await page.locator('.archived-library').innerText(),/Read-Only Library/);
 await page.fill('#search','Retained copy 72');await click('[data-book="doc72"]');
 assert.equal(await page.locator('#editDetails,#deleteBook,#bookform').count(),0);
 assert.match(await page.locator('#modal').innerText(),/Retained copy 72/);
 await page.evaluate(()=>closeModal());
 const blocked=await page.evaluate(async()=>{
  const messages=[];
  for(const attempt of [()=>cloudSave(),()=>saveFreeLibrary(),()=>queueBookAdditions(cloudUser.uid,[{id:'other'}]),()=>cloudRefs()]){
   try{await attempt();messages.push('allowed')}catch(e){messages.push(e.message)}
  }
  editBook(null);editBook('doc72',{},true);
  return [...messages,...alerts.splice(0)];
 });
 assert.equal(blocked.length,6);
 assert.ok(blocked.every(m=>/read-only|requires active Premium/.test(m)),JSON.stringify(blocked));
 await page.evaluate(async()=>{
  calls=[];books=[];await openMobileLibrary(cloudUser,true);
  Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
 });
 await click('#fullArchiveCsv');await wait(()=>files.length===3);
 assert.deepEqual(await page.evaluate(()=>[books.length,calls.length,files[2].data.split('\r\n').length]),[73,0,74]);
 await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:true}));
 const transition=await page.evaluate(async()=>{
  plan=plans.premium;let reopens=0;
  await refreshMobileSubscription(true,()=>reopens++);
  const handled=await openMobileLibrary(cloudUser);
  const restored=[handled,readOnlyArchive(),activeMobilePremium(cloudUser.uid)];
  mobileAccess.paidThroughMs=1;
  await refreshMobileSubscription(true,()=>reopens++);
  return [reopens,...restored];
 });
 assert.deepEqual(transition,[2,false,false,true]);
 // Switching accounts part-way through a full export must emit no file.
 await page.evaluate(async()=>{await enterPlan('former','monthly');go('more','backup');window.switchUser=true});
 await click('#fullArchiveCsv');await wait(()=>!document.querySelector('#fullArchiveCsv').disabled);
 assert.equal(await page.evaluate(()=>files.length),3);
};
