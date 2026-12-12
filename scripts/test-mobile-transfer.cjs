'use strict';
const assert=require('node:assert/strict');
const {resolveSubscriptionAccess}=require('../functions/subscription-access');

module.exports=async function checkTransfer(page){
 const click=s=>page.locator(s).click();
 const wait=fn=>page.waitForFunction(fn);
 const review=async()=>{
  await click('#reviewFreeTransfer');
  await wait(()=>modal.open&&document.querySelector('[data-transfer-items]'));
 };
 const apply=()=>click('.org-shell-heading [data-confirm-action]');
 const premium=resolveSubscriptionAccess({store:'app-store',environment:'production',plan:'lifetime',revoked:false});
 await page.evaluate(async({free,premium})=>{
  window.transferAlerts=[];window.alert=msg=>transferAlerts.push(msg);window.confirm=()=>true;
  window.mem=new Map();window.commits=0;
  window.snap=path=>({id:path.split('/').at(-1),exists:()=>mem.has(path),data:()=>structuredClone(mem.get(path))});
  sdk.doc=(base,...parts)=>[...(typeof base==='string'?[base]:[]),...parts].join('/');
  sdk.collection=sdk.doc;
  sdk.getDocsFromServer=async path=>({docs:[...mem.keys()].filter(key=>key.startsWith(path+'/')).map(snap)});
  sdk.getDocFromServer=async path=>snap(path);
  sdk.deleteField=()=>null;
  sdk.runTransaction=async(_,body)=>{
   const writes=[];
   await body({get:async path=>snap(path),set:(path,value,opts)=>writes.push([path,value,opts?.merge]),
    update:(path,value)=>writes.push([path,value,true])});
   if(window.failCommitAt===commits+1)throw Error('Transfer interrupted');
   for(const [path,value,merge] of writes){
    const data=merge?{...mem.get(path),...value}:value;
    mem.set(path,structuredClone(data));commits++;
   }
  };
  window.signInPlan=async(uid,access)=>{
   cloudReady=false;mobileAccess=null;cloudBusy=false;pendingAdds=[];
   const user={uid,emailVerified:true};auth.currentUser=user;cloudUser=user;
   TTCFirebaseModules.functions.httpsCallable=(_,name)=>async()=>{
    if(name!=='getSubscriptionAccess')throw Error('Unexpected call');
    return {data:access};
   };
   if(!await openMobileLibrary(user)){
    const data=await pullCloud();adopt(data);cloudReady=true;tab='home';render();
   }
  };
  window.upgrade=uid=>signInPlan(uid,premium);
  await signInPlan('upgrade',free);
  books=[
   {id:'local-a',title:'New A',owned:true,author:'A',shelf:'Study',genre:'Fiction'},
   {id:'local-b',title:'New B',owned:true,author:'B',price:'6.25',signed:true,readings:[{started:'2025-02-01'}]},
   {id:'local-c',title:'Another Copy',owned:true,isbn:'9780306406157'}
  ];
  settings.goals={[new Date().getFullYear()]:7};
  settings.virtualShelves=['Study'];
  settings.customCollections=[{id:'reading',name:'Reading List',bookIds:['local-a','local-c']}];
  await cloudSave();
  window.path='users/upgrade/books/';
  mem.set(path+'prior',{title:'Old Cloud Book',isbn:'9780306406157'});
  mem.set('users/upgrade/preferences/library',{libraryName:'My Cloud',goals:{2025:36},userProfile:{firstName:'One'}});
  await upgrade('upgrade');
  await upgrade('upgrade'); // Review must survive a restart after purchase.
 },{free:{...resolveSubscriptionAccess(null),savedIsbnScans:0},premium});
 await review();
 assert.deepEqual(await page.locator('[data-transfer-book]').evaluateAll(els=>els.map(e=>e.checked)),[true,true,false]);
 assert.equal(await page.evaluate(()=>commits),0);
 await click('.org-shell-heading .secondary');await wait(()=>!modal.open);
 assert.equal(await page.evaluate(()=>commits),0);
 await review();
 await page.evaluate(()=>window.failCommitAt=2);
 await apply();await wait(()=>!cloudBusy&&document.querySelector('[data-transfer-progress]').textContent.includes('interrupted'));
 assert.equal(await page.evaluate(()=>commits),1);
 await click('.org-shell-heading .secondary');
 await page.evaluate(()=>{failCommitAt=null});
 await review();
 assert.equal(await page.locator('[data-transfer-book]').count(),2,'A committed insert is skipped on retry');
 await apply();await wait(()=>!modal.open&&!cloudBusy);
 const state=await page.evaluate(async()=>({
  count:books.length,first:mem.get(path+'local-a').title,old:mem.get(path+'prior').title,duplicated:mem.has(path+'local-c'),
  stored:(await freeRecord(cloudUser.uid)).books.length,name:settings.libraryName,collection:settings.customCollections[0].bookIds,
  goals:settings.goals,shelves:settings.virtualShelves,finished:!mobileAccess.transfer,alerts:transferAlerts
 }));
 assert.deepEqual(state,{count:3,first:'New A',old:'Old Cloud Book',duplicated:false,stored:3,name:'My Cloud',collection:['local-a'],
  goals:{[new Date().getFullYear()]:7,2025:36},shelves:['Study'],finished:true,alerts:[]});
 await page.evaluate(()=>upgrade('upgrade'));
 assert.equal(await page.locator('#reviewFreeTransfer').count(),0);
 // The preceding expiration fixture left a local title edit for a monthly user.
 await page.evaluate(async()=>{
  window.remotePath='users/former/books/doc0';
  await offlineRecord('former',state=>({...state,pending:[]}));
  mem.set(remotePath,{...rows[0],readings:[{started:'2020-01-01'},...rows[0].readings],replacementValue:120,
   insuranceDocuments:[{title:'Receipt'}],signaturePhoto:'private',notes:'Newer cloud note'});
  await upgrade('former');
 });
 await review();
 assert.equal(await page.locator('[data-transfer-book]').count(),1);
 assert.equal(await page.isChecked('[data-transfer-book]'),false,'An update is never preselected');
 await click('[data-transfer-book]');
 await page.evaluate(()=>mem.get(remotePath).rating=5);
 await apply();await wait(()=>!cloudBusy&&document.querySelector('[data-transfer-progress]').textContent.includes('cloud copy changed'));
 assert.equal(await page.evaluate(()=>mem.get(remotePath).title),'Retained copy 0');
 await click('.org-shell-heading .secondary');await review();
 await click('[data-transfer-book]');await apply();await wait(()=>!cloudBusy&&!modal.open);
 const remote=await page.evaluate(()=>mem.get(remotePath));
 assert.deepEqual([remote.title,remote.insuranceDocuments[0].title,remote.signaturePhoto,remote.readings.length,
  remote.replacementValue,remote.rating,remote.notes],['Edited, "first" copy','Receipt','private',2,120,5,'Newer cloud note']);
};
