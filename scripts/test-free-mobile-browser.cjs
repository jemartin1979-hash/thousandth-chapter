'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const {resolveSubscriptionAccess}=require('../functions/subscription-access');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
const source=fs.readFileSync('app.js','utf8');
const css=fs.readFileSync('style.css','utf8');

// Exercise the shipping auth observer, IndexedDB, camera callbacks, lookups,
// dialogs and save paths. No real account, camera, or external services.
async function run(engine,platform){
 const browser=await engine.launch(engine===chromium&&process.env.CHROMIUM_PATH?
   {executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']}:{});
 const page=await browser.newPage({viewport:{width:320,height:690},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(4500);
 await page.route('**/*',route=>route.request().resourceType()==='document'?
   route.fulfill({contentType:'text/html',body:html}):route.abort());
 async function boot(offline=false){
  await page.goto('https://mobile.test/');
  await page.addStyleTag({content:css});
  await page.evaluate(({platform,free,offline})=>{
   window.alerts=[];window.alert=s=>alerts.push(s);window.confirm=()=>true;
   window.cloudCalls=[];window.issued=JSON.parse(localStorage.getItem('receipts')||'[]');
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!offline});
   window.Capacitor={getPlatform:()=>platform,isNativePlatform:()=>true,Plugins:{
    FirebaseAuthentication:{signOut:async()=>{},getCurrentUser:async()=>({user:null})}}};
   const user={uid:'reader',email:'reader@example.test',emailVerified:true};
   const session={currentUser:user,authStateReady:async()=>{}};
   window.TTC_TEST_CONFIG={projectId:'demo-ttc-subscriptions'};
   window.TTCFirebaseModules={
    app:{initializeApp:()=>({}),getApp:()=>({})},
    auth:{initializeAuth:()=>session,getAuth:()=>session,setPersistence:async()=>{},
     onAuthStateChanged:(_,listener)=>{window.notifyAuth=listener;window.started=listener(user)}},
    firestore:{getFirestore:()=>({}),doc:(_,...parts)=>parts.join('/'),
     collection:(_,...parts)=>{cloudCalls.push(parts.join('/'));throw Error('Unexpected cloud library access')},
     getDocFromServer:async path=>{
      if(path!=='approvedUsers/reader')cloudCalls.push(path);
      return {exists:()=>true,data:()=>({enabled:true})};
     }},
    functions:{getFunctions:()=>({}),httpsCallable:(_,name)=>async data=>{
     if(name==='getSubscriptionAccess')return {data:{...free,savedIsbnScans:issued.length,pendingScanClaimed:issued.includes(data.pendingScan)}};
     if(name==='claimFreeIsbnScan'){
      if(Object.keys(data).join()!=='receipt'||!/^[a-f0-9]{32}$/.test(data.receipt))throw Error('Unexpected book data');
      if(!issued.includes(data.receipt)){
       if(issued.length>=5)throw Object.assign(Error('Full'),{code:'functions/resource-exhausted',details:{reason:'free-scan-limit'}});
       issued.push(data.receipt);localStorage.setItem('receipts',JSON.stringify(issued));
      }
      if(window.dropReply){window.dropReply=false;throw Error('Lost reply')}
      return {data:{savedIsbnScans:issued.length}};
     }
     if(name==='ttcCatalogLookup')return {data:{books:[]}};
     if(name==='betaAdministration')return {data:{}};
     cloudCalls.push(name);throw Error('Unexpected function');
    }}
   };
   window.simulatedCode='';
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({
    getVideoTracks:()=>[{readyState:'live'}],getTracks:()=>[]})}});
   Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{configurable:true,set(){}});
   HTMLMediaElement.prototype.play=async()=>{};
   window.BarcodeDetector=class {async detect(){return simulatedCode?[{rawValue:simulatedCode}]:[]}};
  },{platform,free:resolveSubscriptionAccess(null),offline});
  await page.addScriptTag({content:source.slice(0,source.lastIndexOf('acknowledgeTestingNotice().then('))});
  await page.evaluate(async()=>{
   checkAndroidAtStartup=()=>{};initializeIOSUpdates=()=>{};
   await startCloud();await window.started;
  });
  assert.equal(await page.evaluate(()=>freeMobile()),true,await page.locator('#app').innerText());
 }
 const state=()=>page.evaluate(()=>({books:books.length,used:mobileAccess.used,claims:issued.length,cloud:cloudCalls}));
 const expectState=async(n,used,claims=used)=>assert.deepEqual(await state(),{books:n,used,claims,cloud:[]});
 const label=async(selector,used)=>{
  const info=await page.locator(selector).evaluate(element=>{
   const box=element.getBoundingClientRect(),anchor=element.previousElementSibling.getBoundingClientRect();
   return {text:element.textContent,below:box.top>=anchor.bottom-0.5,visible:box.height>0&&box.left>=-1&&box.right<=innerWidth+1};
  });
  assert.ok(info.text.startsWith(used+' of 5 free scans used')&&info.below&&info.visible,JSON.stringify(info));
 };
 const click=selector=>page.locator(selector).click();
 const save=async()=>{
  await click('button[form="bookform"]');
  await page.waitForFunction(()=>!cloudBusy&&(!modal.open||modal.dataset.bookDetails||alerts.length));
 };
 const title=value=>page.fill('#f-title',value);
 const pending=async()=>page.evaluate(()=>{const m=document.querySelector('#modal');return {open:m.open,alerts:alerts.slice()}});
 const manual=async()=>{
  await click('.add-book-actions button:first-child');
  await page.evaluate(()=>document.querySelector('#bookform').elements.owned.click());
 };
 const scan=async(code,selector='#bookform .ttc-isbn-scan')=>{
  await page.evaluate(code=>{window.simulatedCode=code},code);
  await click(selector);
  await page.waitForFunction(()=>!document.querySelector('dialog[open] #camera'));
 };
 try{
  await boot();
  await click('[data-tab="add"]');await expectState(0,0);
  await label('[data-free-camera] + [data-free-scans]',0);
  await label('.isbn-query-wrap + [data-free-scans]',0);
  assert.equal(await page.locator('#bulk').count(),0);
  await click('[data-free-camera]');
  await label('.ttc-scan-heading + [data-free-scans]',0);
  await click('#scanCancel');await expectState(0,0);
  await manual();await label('#bookform [data-free-scans]',0);
  await scan('9780306406157');
  await page.evaluate(()=>closeModal());
  await expectState(0,0);
  // A typed ISBN and an unsaved scan are both free.
  await manual();await title('Manual');await page.fill('#f-isbn','9780306406157');await save();
  await expectState(1,0);
  // Normal editor scan, failed local write, lost response and safe retry.
  await manual();await title('From editor');await scan('9780140328721');
  await page.evaluate(()=>{
   const original=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){
    IDBObjectStore.prototype.put=original;throw Error('Storage full');
   };
  });
  await save();assert.match((await pending()).alerts.pop(),/Storage full/);await expectState(1,0);
  await page.evaluate(()=>{alerts.length=0;window.dropReply=true});
  await save();assert.match((await pending()).alerts.pop(),/Lost reply/);await expectState(1,0,1);
  await page.evaluate(()=>{alerts.length=0});
  await save();await expectState(2,1);
  // The two lookup camera buttons both carry the barcode into the editor.
  await page.evaluate(()=>{fetchSearchBatch=async s=>{
   s.sources.forEach(p=>p.done=true);
   if(s.isbn==='9780061120084')s.results=[{isbn:s.isbn,title:'From catalog',author:'Example'}];
  }});
  await scan('9780061120084','[data-free-camera]');
  await click('#lookupResults button.book');
  await save();await expectState(3,2);
  await scan('9780143127741','.isbn-query-wrap .ttc-isbn-scan');
  await click('#lookup button:not(.ttc-isbn-scan)');
  await page.getByRole('button',{name:'Enter ISBN manually'}).click();
  await title('No match');await save();await expectState(4,3);
  // A changed ISBN from an editor scan spends one scan, never a book slot.
  await page.evaluate(()=>editBook(books[0].id,{},true));await scan('9780141187761');await save();
  await expectState(4,4);await page.evaluate(()=>closeModal());
  await manual();await title('Last scan');await scan('9780439554930');await save();await expectState(5,5);
  await label('[data-free-camera] + [data-free-scans]',5);
  assert.ok(await page.isDisabled('[data-free-camera]'));assert.ok(await page.isDisabled('.isbn-query-wrap .ttc-isbn-scan'));
  await manual();await label('#bookform [data-free-scans]',5);assert.ok(await page.isDisabled('#bookform .ttc-isbn-scan'));
  await title('Manual after five');await page.fill('#f-isbn','9780307474278');await save();await expectState(6,5);
  await page.evaluate(async()=>{
   books=books.concat(Array.from({length:13},(_,i)=>({title:'Wish '+i,id:'wish-'+i,wishlist:true,readings:[]})));
   await cloudSave();
  });
  await manual();await title('Twentieth');await save();await expectState(20,5);
  await label('#cloudStatus + [data-free-scans]',5);
  await click('#openFullLibrary');
  assert.equal(await page.isVisible('#librarySourceStatus'),false);
  const originalId=await page.evaluate(()=>books[1].id);
  await page.locator('#results [data-book="'+originalId+'"]').click();
  await click('#editDetails');await title('Edited at both limits');await save();await expectState(20,5);
  assert.equal(await page.evaluate(id=>books.find(b=>b.id===id).title,originalId),'Edited at both limits');
  await page.evaluate(()=>closeModal());
  // Even a direct save bypassing the Add page cannot insert record 21.
  const denied=await page.evaluate(async()=>{
   books.push({id:'extra',title:'Overflow'});
   try{await cloudSave()}catch(e){return e.message}finally{books.pop()}
  });
  assert.match(denied,/20 books/);
  await expectState(20,5);
  await boot(true);await expectState(20,5);
  assert.equal(await page.evaluate(id=>books.find(b=>b.id===id).title,originalId),'Edited at both limits');
  await page.evaluate(id=>editBook(id,{},true),originalId);await title('Edited offline');await save();
  await expectState(20,5);
  await boot();await expectState(20,5);assert.equal(await page.evaluate(id=>books.find(b=>b.id===id).title,originalId),'Edited offline');
  await page.evaluate(id=>editBook(id,{},true),originalId);
  await click('#deleteBook');await click('[data-yes]');await page.waitForFunction(()=>!modal.open&&!cloudBusy);
  await expectState(19,5);await click('[data-tab="add"]');await label('.isbn-query-wrap + [data-free-scans]',5);
  await manual();await title('Replacement');await save();await expectState(20,5);
  await click('[data-tab="more"]');
  assert.ok(await page.locator('#cloudLogout').isVisible());
  // Server and local save checks remain authoritative if UI state is stale.
  const blocked=await page.evaluate(async()=>{
   const original=books[0];
   books[0]={...original,isbn:'9780306406157'};
   try{await cloudSave(original.id)}catch(e){return e.message}finally{books[0]=original}
  });
  assert.match(blocked,/5 free scans/);
  await expectState(20,5);
  await page.evaluate(async()=>{
   const other={uid:'second',emailVerified:true};auth.currentUser=other;cloudUser=other;
   issued=[];await openMobileLibrary(other);
  });
  await expectState(0,0);
  await page.evaluate(async()=>{
   books=Array.from({length:20},(_,i)=>({id:'second-'+i,title:'Example '+i,owned:true,readings:[],format:'Paperback'}));
   await cloudSave();editBook(books[0].id,{},true);
  });
  await scan('9780306406157');await save();await expectState(20,1);
  await click('#editDetails');await title('Edit at book limit only');await save();await expectState(20,1);
  await click('#editDetails');await scan('9780061120084');
  await page.evaluate(()=>{issued.push('second-device-2','second-device-3','second-device-4','second-device-5')});
  await save();assert.match((await pending()).alerts.pop(),/5 free scans/);
  await expectState(20,5);await label('#bookform [data-free-scans]',5);
  assert.equal(await page.evaluate(()=>books[0].isbn),'9780306406157');
  await page.evaluate(()=>{alerts.length=0});
  await page.fill('#f-isbn','9780140328721');await save();await expectState(20,5);
  assert.equal(await page.evaluate(()=>books[0].isbn),'9780140328721');
  assert.deepEqual(errors,[]);
  console.log('PASS: '+platform+' Free mobile scan count, 20/5 limits, camera routes, retries, edit at both limits, offline reopen and deletion');
 }catch(e){
  console.error({platform,errors,details:await pending().catch(()=>null),body:(await page.locator('body').innerText()).slice(-700)});
  throw e;
 }finally{await browser.close()}
}
(async()=>{
 await run(chromium,'android');
 await run(process.env.TTC_LOCAL_IOS_STYLING_ONLY==='1'?chromium:webkit,'ios');
})().catch(error=>{console.error(error);process.exitCode=1});
