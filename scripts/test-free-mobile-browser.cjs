'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const {resolveSubscriptionAccess}=require('../functions/subscription-access');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
const source=fs.readFileSync('app.js','utf8');
const css=fs.readFileSync('style.css','utf8');

// Test actual edits and direct save attempts, including stale UI state. A plan
// change must never discard fields that are hidden from a Free user.
async function checkFreeFeatures(page){
 const click=selector=>page.locator(selector).click();
 const wait=fn=>page.waitForFunction(fn);
 const absent=async selector=>assert.equal(await page.locator(selector).count(),0,selector);
 const visible=async selector=>assert.ok(await page.locator(selector).isVisible(),selector);
 await page.evaluate(async()=>{
  if(modal.open)closeModal();
  const user={uid:'features',emailVerified:true};cloudUser=user;auth.currentUser=user;issued=[];alerts=[];
  await openMobileLibrary(user);
  books=['Alpha','Beta','Gamma'].map((title,i)=>({title,author:'Alex Author',id:'item'+i,owned:true,
   format:'Paperback',genre:'Fantasy',isbn:'',publisher:'Quill',status:'Not started',readings:[]}));
  await cloudSave();go('library');
 });
 await absent('#genre,#status,#language,#feature,#year,#series,#format,#mode option[value="lendable"]');
 assert.equal(await page.locator('#openLending:visible,#discoverWishlist:visible').count(),0);
 // Back restores an active search. A fresh visit via Library shows every book.
 assert.equal(await page.inputValue('#mode'),'all');
 await page.selectOption('#mode','owned');
 await page.fill('#search','Beta');
 await click('[data-tab="goals"]');
 assert.equal(await page.evaluate(()=>ttcRestoreNavigation()),true);
 assert.equal(await page.inputValue('#mode'),'owned');
 assert.equal(await page.inputValue('#search'),'Beta');
 await click('[data-tab="goals"]');
 await click('[data-tab="library"]');
 assert.equal(await page.inputValue('#mode'),'all');
 assert.equal(await page.inputValue('#search'),'');
 assert.equal(await page.locator('#results [data-book]').count(),3);
 await page.fill('#search','Quill');
 assert.equal(await page.locator('#results [data-book]').count(),0);
 await page.fill('#search','Alex Author');
 assert.equal(await page.locator('#results [data-book]').count(),3);
 await click('#openCollectionIntelligence');
 await visible('[data-free-fix] button');
 assert.equal(await page.locator('[data-free-fix]').count(),1);
 await absent('#healthScope,#healthVerify,#healthGroups,[data-more="statistics"],[data-more="insurance"],[data-more="sharing"],#restore,#export');
 await click('[data-free-fix] button');
 await absent('#readingHistory,#addReading,#signatureDetails,#book-boxed-set,[data-insurance-edit],[name="replacementValue"]');
 await page.fill('#book-price','12.34');
 await page.fill('#started','2024-03-02');
 await page.fill('#finished','2024-04-09');
 await page.evaluate(()=>{const form=document.querySelector('#bookform');for(const k of ['signed','arc','firstEdition'])form.elements[k].click()});
 await click('button[form="bookform"]');
 await wait(()=>!cloudBusy&&!modal.dataset.bookEditor);
 const book=await page.evaluate(()=>books.find(b=>b.id==='item0'));
 assert.deepEqual([Number(book.price),book.signed,book.arc,book.firstEdition,book.status],[12.34,true,true,true,'Finished']);
 assert.deepEqual(book.readings,[{started:'2024-03-02',finished:'2024-04-09'}]);
 await page.evaluate(()=>{if(modal.open)closeModal();go('more','profile')});
 assert.deepEqual(await page.locator('#freeTheme option').allTextContents(),['Classic','Lavender']);
 await page.selectOption('#freeAppearance [data-recommendation-language]','fr');
 await page.selectOption('#freeTheme','Lavender');await click('#freeStretch');await click('#freeAppearance button');
 await wait(()=>!cloudBusy&&settings.stretchCoverPhotos===true&&settings.theme==='Lavender');
 assert.equal(await page.evaluate(()=>settings.recommendationLanguage),'fr');
 await click('[data-tab="goals"]');
 await absent('#year,.goal-pace,#physicalForm');
 for(const goal of [10,24]){
  await page.fill('#freeAnnualGoal',String(goal));await click('#annualForm button');
  await page.waitForFunction(n=>!cloudBusy&&settings.goals[new Date().getFullYear()]===n,goal);
 }
 await absent('.goal-pace');
 await click('[data-tab="library"]');await click('#openBookshelf');
 await absent('[data-org-kind="series"],[data-bulk-move],[data-bulk-target]');
 await click('[data-org-kind="collections"]');
 await page.fill('[data-new-collection] input','Favorites');await click('[data-new-collection] button');
 await wait(()=>!cloudBusy&&document.querySelector('[data-assign]'));
 assert.equal(await page.locator('[data-new-collection]').isVisible(),false);
 await click('[data-assign]');await click('[data-assign-id="item0"]');await click('[data-save]');
 await click('[data-collections] button:text-is("Rename")');
 await page.fill('[data-rename-collection] input','Top Picks');await click('[data-rename-collection] button');
 await wait(()=>!cloudBusy&&settings.customCollections[0].name==='Top Picks');
 assert.deepEqual(await page.evaluate(()=>settings.customCollections[0].bookIds),['item0']);
 await click('[data-org-kind="shelves"]');await click('[data-shelf-manage]');
 await page.fill('[data-new-shelf] [name="name"]','Den');await click('[data-new-shelf] button');
 await wait(()=>!cloudBusy&&shelfState()[0]==='Den');
 assert.equal(await page.locator('[data-new-shelf]').isVisible(),false);
 for(const i of [0,1]){
  await click('[data-shelf-book="item'+i+'"] [data-move-one]');
  await page.waitForFunction(i=>!cloudBusy&&books.find(b=>b.id==='item'+i).shelf==='Den',i);
 }
 await click('.ttc-shelf-controls summary');await page.fill('[data-rename]','Study');await click('[data-save-shelf]');
 await wait(()=>!cloudBusy&&books.filter(b=>b.shelf==='Study').length===2);
 assert.deepEqual(await page.evaluate(()=>shelfState()),['Study']);
 await page.evaluate(()=>{closeModal();editBook('item2',{},true)});
 assert.deepEqual(await page.locator('select[name="shelf"] option').allTextContents(),['Unassigned','Study']);
 await page.evaluate(()=>{closeModal();go('add')});
 await absent('#lookupMode option[value="asin"]');
 for(const query of ['https://www.goodreads.com/book/show/1234','B001234567']){
  await page.fill('#query',query);await click('#lookup button:not(.ttc-isbn-scan)');
  assert.match(await page.locator('#lookupResults').innerText(),/Premium/);
 }
 await page.fill('#query','9780306406157');await click('#lookup button:not(.ttc-isbn-scan)');
 assert.equal(await page.inputValue('#f-isbn'),'9780306406157');
 await page.evaluate(()=>closeModal());
 const checks=await page.evaluate(async()=>{
  const tests=[
   ()=>settings.customCollections.push({id:'other',name:'Other',bookIds:[]}),
   ()=>settings.virtualShelves.push('Attic'),
   ()=>settings.virtualShelfLayouts.push({name:'Attic'}),
   ()=>books[2].shelf='Attic',
   ()=>books.forEach(b=>b.shelf=''),
   ()=>settings.goals[new Date().getFullYear()+1]=99,
   ()=>settings.homeRows=[],
   ()=>settings.theme='Midnight',
   ()=>settings.seriesSets=[],
   ()=>books[0].readings.push({started:'2024-09-09'}),
   ()=>books[0].replacementValue=99,
   ()=>books[0].insuranceDocuments=[{title:'Proof'}],
   ()=>books[0].signaturePhoto='data:photo',
   ()=>books[0].lendable=true
  ];
  const result=[];
  for(const change of tests){
   const prior=clone({books,settings}),revision=mobileAccess.revision;
   change();
   try{await cloudSave();result.push('allowed')}catch(e){result.push(e.message)}
   finally{books=prior.books;settings=prior.settings}
   if(revision!==mobileAccess.revision)throw Error('Invalid change was persisted: '+change);
  }
  return result;
 });
 assert.deepEqual(checks.map(s=>/Free|Premium|starter theme/.test(s)),Array(14).fill(true),JSON.stringify(checks));
 await page.evaluate(async()=>{
  const user=cloudUser;
  const stored=await freeRecord(user.uid,r=>{
   r.settings.homeTiles=['missingSetBooks'];
   r.settings.homeRows=[{source:'a'.repeat(64),kind:'tbr'}];
   r.settings.goals[new Date().getFullYear()-1]=100;
   r.books.find(b=>b.id==='item2').shelf='Dormant';
   const book=r.books.find(b=>b.id==='item0');
   Object.assign(book,{signaturePhoto:'prior signature',insuranceDocuments:[{title:'Prior receipt'}],boxedSet:'Set',
    valuationHistory:[{value:90}],replacementValue:90,readings:[{finished:'2022-05-06'},...book.readings]});
   return r;
  });
  beginFreeLibrary(user.uid,stored);
 });
 await absent('[data-home-tile="missingSetBooks"],.goal-pace');
 assert.equal(await page.locator('[data-home-row] h2').first().textContent(),'Recently Added');
 assert.deepEqual(await page.evaluate(()=>shelfState()),['Study']);
 await page.evaluate(()=>editBook('item0',{},true));
 await page.fill('#f-title','Corrected title');await click('button[form="bookform"]');
 await wait(()=>!cloudBusy&&!modal.dataset.bookEditor);
 const saved=await page.evaluate(async()=>(await freeRecord(cloudUser.uid)).books.find(b=>b.id==='item0'));
 assert.deepEqual([saved.title,saved.signaturePhoto,saved.boxedSet,saved.insuranceDocuments[0].title,
  saved.valuationHistory[0].value,saved.replacementValue,saved.readings.length,saved.readings[0].finished],
  ['Corrected title','prior signature','Set','Prior receipt',90,90,2,'2022-05-06']);
 await page.evaluate(()=>{closeModal();editBook('item2',{},true)});
 await page.fill('#started','2024-05-01');await click('button[form="bookform"]');
 await wait(()=>!cloudBusy&&!modal.dataset.bookEditor);
 assert.deepEqual(await page.evaluate(async()=>{
  const state=await freeRecord(cloudUser.uid),third=state.books.find(b=>b.id==='item2');
  return [state.settings.goals[new Date().getFullYear()-1],third.shelf,third.readings.at(-1).started];
 }),[100,'Dormant','2024-05-01']);
 assert.deepEqual(await page.evaluate(()=>({cloudCalls,alerts})),{cloudCalls:[],alerts:[]});
 // Simulate a newly verified subscription. Do not call any live service.
 await page.evaluate(async premium=>{
  if(modal.open)closeModal();
  TTCFirebaseModules.functions.httpsCallable=()=>async()=>({data:premium});
  if(await openMobileLibrary(cloudUser)||freeMobile())throw Error('Premium access rejected');
  go('add');
 },resolveSubscriptionAccess({store:'app-store',plan:'lifetime',environment:'sandbox',revoked:false}));
 await absent('#bulk');await visible('.isbn-query-wrap .ttc-isbn-scan');await absent('[data-free-scans]');
 await click('[data-tab="library"]');await visible('#genre');await visible('#format');
 await page.fill('#search','Quill');assert.equal(await page.locator('#results [data-book]').count(),3);
 await click('#openBookshelf');await click('[data-shelf-manage]');
 await visible('[data-bulk-move]');await visible('[data-new-shelf]');await visible('[data-org-kind="series"]');
 await page.evaluate(()=>{closeModal();editBook('item1',{},true)});
 await visible('#book-boxed-set');await visible('[data-insurance-edit]');
 await visible('#readingHistory');
}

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
 async function boot(offline=false,mockStore=false){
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
     if(name==='ttcCatalogReview'&&data.action==='access')return {data:{trusted:false}};
     if(name==='ttcCatalogPropose'){
      const allowed=['isbn','title','author','genre','format','publisher','published','pages','durationMinutes','narrator','series','boxedSet','volume','language','edition'];
      if(Object.keys(data).join()===(data.checkOnly===true?'editions,checkOnly':'editions')&&Array.isArray(data.editions)&&data.editions.length<=20&&
         data.editions.every(r=>r.title&&r.author&&r.isbn&&Object.keys(r).every(k=>allowed.includes(k))))
       return {data:{processed:data.editions.length,matches:data.editions.map(()=>null)}};
      cloudCalls.push('Invalid catalog contribution');throw Error('Personal information in catalog request');
     }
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
  const app=source.slice(0,source.lastIndexOf('acknowledgeTestingNotice().then('));
  assert.ok(app.includes('const storePurchasesEnabled=false;'));
  // Only this isolated test page gets a mock checkout. No runtime switch is shipped.
  await page.addScriptTag({content:mockStore?app.replace('const storePurchasesEnabled=false;','const storePurchasesEnabled=true;'):app});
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
  await click(await page.locator('#saveFinish').count()?'#saveFinish':'button[form="bookform"]');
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
  if(selector.startsWith('.isbn-query-wrap'))await page.waitForFunction(()=>!document.querySelector('#singleBookScan video')&&!!document.querySelector('#lookupResults button'));
  else await page.waitForFunction(()=>!document.querySelector('dialog[open] #camera'));
 };
 try{
  await boot();
  const language=page.locator('#freeLanguageSetup [data-recommendation-language]');
  assert.equal(await language.inputValue(),'en');assert(await language.evaluate(el=>el.required));
  await language.selectOption('es');await click('#freeLanguageSetup [type=submit]');
  await page.waitForFunction(()=>!cloudBusy&&settings.recommendationLanguage==='es'&&!document.querySelector('#freeLanguageSetup'));
  await click('[data-tab="add"]');await expectState(0,0);
  await label('.isbn-query-wrap + [data-free-scans]',0);
  assert.equal(await page.locator('#bulk').count(),0);
  await click('.isbn-query-wrap .ttc-isbn-scan');
  await page.locator('#singleBookScan video').waitFor();
  await label('.isbn-query-wrap + [data-free-scans]',0);
  await click('#rapidToggle');await expectState(0,0);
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
  // The one lookup camera carries the scanned ISBN through matched and unmatched saves.
  await page.evaluate(()=>{fetchSearchBatch=async s=>{
   s.sources.forEach(p=>p.done=true);
   if(s.isbn==='9780061120084')s.results=[{isbn:s.isbn,title:'From catalog',author:'Example'}];
  }});
  await scan('9780061120084','.isbn-query-wrap .ttc-isbn-scan');
  await page.locator('dialog[open] #bookform').waitFor();
  assert.equal(await page.locator('#f-title').inputValue(),'From catalog');
  assert.ok(await page.isVisible('#saveFinish'));
  await save();await expectState(3,2);
  assert.match(await page.innerText('#rapidProgress'),/1 Added/);
  await scan('9780143127741','.isbn-query-wrap .ttc-isbn-scan');
  assert.match(await page.innerText('#rapidProgress'),/1 Unmatched/);
  await page.getByRole('button',{name:'Enter ISBN manually'}).click();
  await title('No match');await save();await expectState(4,3);
  // A changed ISBN from an editor scan spends one scan, never a book slot.
  await page.evaluate(()=>editBook(books[0].id,{},true));await scan('9780141187761');await save();
  await expectState(4,4);await page.evaluate(()=>closeModal());
  await manual();await title('Last scan');await scan('9780439554930');await save();await expectState(5,5);
  assert.ok(await page.isDisabled('.isbn-query-wrap .ttc-isbn-scan'));
  await manual();await label('#bookform [data-free-scans]',5);assert.ok(await page.isDisabled('#bookform .ttc-isbn-scan'));
  await title('Manual after five');await page.fill('#f-isbn','9780307474278');await save();await expectState(6,5);
  await page.evaluate(async()=>{
   books=books.concat(Array.from({length:13},(_,i)=>({title:'Wish '+i,id:'wish-'+i,wishlist:true,readings:[]})));
   await cloudSave();
  });
  await manual();await title('Twentieth');await save();await expectState(20,5);
  assert.equal(await page.locator('#cloudStatus').count(),0);await label('.ttc-compact-page-heading + [data-free-scans]',5);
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
  assert.equal(await page.locator('#freeLanguageSetup').count(),0);
  assert.equal(await page.evaluate(()=>settings.recommendationLanguage),'es');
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
  await checkFreeFeatures(page);
  await boot();
  await require('./test-archive-mobile.cjs')(page);
  await require('./test-mobile-transfer.cjs')(page);
  await require('./test-tester-upgrade.cjs')(page);
  await boot(false,true);
  await require('./test-mobile-billing.cjs')(page);
  console.log('PASS: '+platform+' Free upgrades, duplicate review, interrupted uploads, conflict detection and monthly renewal');
  console.log('PASS: '+platform+' monthly local edits, annual read-only, offline archive, full CSV, interrupted downloads and account switches');
  assert.deepEqual(errors,[]);
  console.log('PASS: '+platform+' Free organization, search, goals, health, dates, prices, local guards, retained data and Premium controls');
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
