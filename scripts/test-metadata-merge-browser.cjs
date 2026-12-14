'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
 const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:360,height:820}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}):r.abort());
 await page.goto('https://test.invalid/');await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(async()=>{
  document.getElementById('testingNotice').remove();db=await openDB();
  cloudUser={uid:'one'};auth={currentUser:cloudUser};cloudReady=true;webSubscriptionAccess={owner:'one',plan:'annual',paidThroughMs:null};
  settings=defaults();
  books=[{id:'poison',title:'A Poison Dark and Drowning',author:'Jessica Cluess',genre:'Young Adult',genres:['Young Adult'],isbn:'9780306406157',format:'Paperback',pages:300,owned:true,readings:[]}];
  const evidence={at:Date.now(),values:{genre:'Fantasy, Fiction, Magic',pages:310,author:'JESSICA CLUESS, Second Author',language:'English'},sources:{genre:'Open Library'},edition:true};
  window.scans=0;researchHealthBook=async()=>{window.scans++;return evidence};
  window.allowSave=true;window.saves=0;
  // Exercise the real review save path. The separate two-device test keeps
  // independent remote state and also checks the actual database patches.
  scheduleCatalogIndex=()=>{};
  store={};sdk={
   collection:(_,a,b,c)=>[a,b,c].join('/'),doc:(base,...parts)=>[...(typeof base==='string'?[base]:[]),...parts].join('/'),
   deleteField:()=>null,
   runTransaction:async(_,run)=>{
    window.saves++;if(!window.allowSave)throw Error('Storage unavailable');
    return run({get:async key=>{
     const id=key.split('/').pop(),row=key.includes('/books/')?books.find(b=>b.id===id):settings;
     return {id,exists:()=>!!row,data:()=>structuredClone(row)};
    },update(){},set(){}});
   }
  };
  document.querySelector('#app').replaceChildren();healthPanel();
 });
 await page.click('#healthVerify');
 await page.waitForFunction(()=>!document.querySelector('#healthVerify').disabled);
 const row=name=>page.locator('article.ttc-metadata-suggestion').filter({has:page.locator('h4',{hasText:name})});
 const genre=row(/^Genre$/),author=row(/^Author/),pages=row(/^Page Count$/);
 const edit=page.locator('[data-combined]'),save=page.locator('.ttc-metadata-confirm [data-yes]');
 assert.deepEqual(await genre.locator('.ttc-metadata-identity button').evaluateAll(btns=>btns.map(b=>b.getAttribute('aria-label'))),['Accept Suggestion','Merge Genre','Remove Suggestion']);
 assert.equal(await genre.locator('[data-merge]').evaluate(b=>getComputedStyle(b).color),'rgb(19, 105, 189)');
 assert.equal(await pages.locator('[data-merge]').count(),0);
 assert.equal(await row(/^Language$/).locator('[data-merge]').count(),0);
 assert.equal(await genre.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 const confirmChange=async()=>{
  await save.click();
  await page.waitForSelector('.ttc-metadata-confirm',{state:'detached'});
 };
 await genre.locator('[data-merge]').click();
 assert.equal(await edit.inputValue(),'Young Adult, Fantasy, Fiction, Magic');
 await page.click('.ttc-metadata-confirm [data-cancel]');
 assert.deepEqual(await page.evaluate(()=>[books[0].genre,saves]),['Young Adult',0]);
 await genre.locator('[data-merge]').click();
 await edit.fill(' , ');await save.click();assert.equal(await page.locator('#metadataProblem').isVisible(),true);
 await edit.fill('Young Adult, Fantasy, Fiction, Magic, FANTASY ; young adult');await confirmChange();
 assert.deepEqual(await page.evaluate(()=>[bookGenres(books[0]),books[0].genre,books[0].genreManual,saves]),[['Young Adult','Fantasy','Fiction','Magic'],'Young Adult, Fantasy, Fiction, Magic',true,1]);
 assert.equal(await genre.count(),0);
 await author.locator('[data-merge]').click();assert.equal(await edit.inputValue(),'Jessica Cluess, Second Author');
 await edit.fill('Jessica Cluess, Another Writer');await page.evaluate(()=>window.allowSave=false);await confirmChange();
 assert.deepEqual(await page.evaluate(()=>[books[0].author,settings.metadataDismissals?.length||0]),['Jessica Cluess',0]);
 await author.locator('[data-merge]').click();await page.evaluate(()=>{window.allowSave=true;books[0].author='Updated Name'});await confirmChange();
 assert.deepEqual(await page.evaluate(()=>[books[0].author,saves]),['Updated Name',2]);
 await author.locator('[data-merge]').click();await edit.fill('Updated Name, Another Writer');await confirmChange();
 assert.equal(await page.evaluate(()=>books[0].author),'Updated Name, Another Writer');
 assert.equal(await author.count(),0);
 await pages.locator('[data-accept]').click();await confirmChange();
 assert.equal(await page.evaluate(()=>books[0].pages),310);
 await row(/^Language$/).locator('[data-remove]').click();await confirmChange();
 assert.equal(await page.evaluate(()=>books[0].language),undefined);
 assert.equal(await page.locator('.ttc-metadata-suggestion').count(),0);
 assert.deepEqual(await page.locator('[data-review-counts] strong').allTextContents(),['0','3','1','0']);
 await page.click('[data-review-close]');await page.click('#healthVerify');
 assert.equal(await page.locator('.ttc-metadata-suggestion').count(),0);
 await page.waitForFunction(()=>!document.querySelector('#healthVerify').disabled);
 assert.equal(await page.evaluate(()=>scans),1,'accepted, merged and dismissed fields did not trigger a second scan');
 await page.click('[data-review-close]');
 // Use real IndexedDB and mock the network. An unchanged 545-book library
 // must not re-query the catalog or issue one cloud read per book.
 await page.evaluate(()=>{
  window.remote=new Map();window.calls=[];window.reads=0;window.writes=0;
  store={};sdk={...sdk,
   documentId:()=>'__name__',where:(field,op,ids)=>({field,op,ids}),
   query:(path,filter)=>({path,...filter}),
   getDocsFromServer:async query=>{
    const {path,field,op,ids}=typeof query==='string'?{path:query}:query;
    if(path!=='users/one/metadataReviewsV1'||ids&&(field!=='__name__'||op!=='in'||!ids.length))throw Error('Unexpected query');
    if(window.readOutage)throw Object.assign(Error('Network unavailable'),{code:'unavailable'});
    const rows=ids?ids.map(id=>remote.get(path+'/'+id)).filter(Boolean):[...remote.values()];
    reads++;window.lastRows=rows.length;
    return {docs:rows.map(row=>({data:()=>structuredClone(row)}))};
   },
   setDoc:async(path,patch,opts)=>{
    if(!opts.merge)throw Error('Replaced manifest');
    if(window.failNextWrite){window.failNextWrite=false;throw Error('Network interrupted')}
    writes++;remote.set(path,{...remote.get(path),...patch});
   }
  };
  window.freshPanel=()=>{document.querySelector('#app').replaceChildren();healthEvidenceCache.clear();healthPanel()};
  window.makeBook=i=>({id:'book'+i,title:'Entry '+i,author:'Reader',published:'2024',format:'Paperback',pages:200,
    isbn:'9780306406157',owned:true,readings:[],cover:'sample'});
  books=Array.from({length:545},(_,i)=>makeBook(i));settings=defaults();
  researchHealthBook=async(book,fresh)=>{
   if(!fresh)throw Error('Stale evidence');
   calls.push(book.id);
   if(book.id==='book548'&&window.outage)throw Error('Offline');
   const values=book.id==='book545'?{pages:220,language:'English'}:{pages:200};
   return {values,sources:{pages:'TTC Catalog',language:'TTC Catalog'},edition:true};
  };
  freshPanel()
 });
 const scan=async()=>{
  await page.click('#healthVerify');
  await page.waitForFunction(()=>!document.querySelector('#healthVerify').disabled,null,{timeout:25000});
  assert.match(await page.locator('[data-review-status]').innerText(),/Checked/);
  return page.evaluate(()=>calls.splice(0));
 };
 const reopen=async()=>{
  await page.click('[data-review-close]');await page.evaluate(()=>freshPanel());return scan();
 };
 assert.equal((await scan()).length,545);
 const totals=await page.evaluate(()=>[reads,writes]);
 assert.equal(totals[0],1);assert(totals[1]>0&&totals[1]<=16);
 assert.deepEqual(await reopen(),[]);
 assert.deepEqual(await page.evaluate(()=>[reads,writes]),totals);
 // A second device restores checkpoints without 545 catalog lookups.
 await page.evaluate(()=>new Promise((resolve,reject)=>{
  const tx=db.transaction('state','readwrite');tx.objectStore('state').clear();tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)
 }));
 assert.deepEqual(await reopen(),[]);assert.equal(await page.evaluate(()=>reads),2);
 assert.deepEqual(await reopen(),[]);assert.equal(await page.evaluate(()=>reads),2);
 await page.evaluate(()=>{books[100].publisher='Changed';books.push(makeBook(545))});
 assert.deepEqual(await reopen(),['book100','book545']);
 assert.equal(await pages.count(),1);
 assert.deepEqual(await reopen(),[],'unanswered suggestions reopen without researching');
 assert.equal(await pages.count(),1);
 assert.equal(await page.evaluate(()=>lastRows),1,'one pending book reads only its manifest document');
 // A failed manifest read must not hide a pending review or start a mass rescan.
 await page.evaluate(()=>{window.readOutage=true;books.push(makeBook(547))});
 assert.deepEqual(await reopen(),[]);
 assert.equal(await pages.count(),1);
 assert.match(await page.locator('[data-review-status]').innerText(),/1 To Retry/);
 await page.evaluate(()=>{window.readOutage=false});
 assert.deepEqual(await reopen(),['book547']);
 await pages.locator('[data-remove]').click();await page.click('[data-later]');
 await page.waitForSelector('.ttc-metadata-confirm',{state:'detached'});
 await row(/^Language$/).locator('[data-accept]').click();await save.click();
 await page.waitForSelector('.ttc-metadata-confirm',{state:'detached'});
 await page.evaluate(()=>{books.push(makeBook(546));books[44].title='Edited Title'});
 assert.deepEqual(await reopen(),['book44','book545','book546']);
 await pages.locator('[data-remove]').click();await save.click();
 await page.waitForSelector('.ttc-metadata-confirm',{state:'detached'});
 assert.deepEqual(await reopen(),[]);
 await page.evaluate(()=>{window.outage=true;books.push(makeBook(548))});
 assert.deepEqual(await reopen(),['book548']);assert.match(await page.locator('[data-review-status]').innerText(),/1 To Retry/);
 await page.evaluate(()=>{window.outage=false});
 assert.deepEqual(await reopen(),['book548']);assert.deepEqual(await reopen(),[]);
 assert.deepEqual(await page.evaluate(()=>[healthPercent(3292,3294),healthPercent(3294,3294),healthPercent(0,0)]),[99,100,0]);
 await page.click('[data-review-close]');
 await page.evaluate(()=>{books[0].isbn='';books[1].isbn='';freshPanel()});
 assert.match(await page.locator('#healthTotals').innerText(),/Applicable Core Fields/);
 assert.match(await page.locator('#healthTotals').innerText(),/99% core details complete/);
 assert.equal(await page.locator('#healthTotals .bar i').evaluate(el=>el.style.width),'99%');
 console.log('PASS 545 receipts, no repeat reads for unchanged completed books, cross-device restore, edit/new/defer/partial decisions, outage retry and 99% score');
 // A specific edition supplied by a matching source can be missing.
 // Keep the evidence locally without re-fetching or flagging other copies.
 const editions=page.locator('#healthGroups .audit-row').filter({has:page.getByText('Edition',{exact:true})});
 assert.equal(await editions.count(),0);
 await page.evaluate(()=>{
  books=[makeBook(900),makeBook(901)];
  researchHealthBook=async book=>{
   calls.push(book.id);
   return {values:{edition:book.id==='book900'?'Revised':'Unknown'},sources:{edition:'TTC Catalog'},edition:true};
  };
  freshPanel()
 });
 assert.deepEqual(await scan(),['book900','book901']);
 assert.equal(await row(/^Edition$/).count(),1,'do not offer placeholder editions');
 await page.click('[data-review-close]');
 assert.equal(await editions.locator('.audit-count').textContent(),'1 missing ›');
 const beforeRestore=await page.evaluate(()=>reads);
 await page.evaluate(()=>freshPanel());
 await editions.waitFor();
 await editions.click();
 assert.deepEqual(await page.locator('#healthResults [data-book]').evaluateAll(rows=>rows.map(r=>r.dataset.book)),['book900']);
 assert.equal(await page.evaluate(()=>reads),beforeRestore);
 assert.deepEqual(await scan(),[]);
 await row(/^Edition$/).locator('[data-remove]').click();await confirmChange();
 await page.click('[data-review-close]');
 assert.equal(await editions.count(),0);
 assert.deepEqual(await scan(),[]);
 await page.click('[data-review-close]');
 assert.equal(await editions.count(),0);
 // A dismissal saved on a second device must also clear the old local audit warning.
 await page.evaluate(()=>{books[0].title='Different Copy';settings.metadataDismissals=[]});
 assert.deepEqual(await scan(),['book900']);
 await page.click('[data-review-close]');
 assert.equal(await editions.count(),1);
 await page.evaluate(async()=>{
  const key='b'+await metadataDigest('book900'),doc=remote.get('users/one/metadataReviewsV1/'+key[1]);
  const row=JSON.parse(doc[key]);
  doc[key]=JSON.stringify({version:row.version,state:'complete',at:row.at+1});
 });
 assert.deepEqual(await scan(),[]);
 await page.click('[data-review-close]');
 assert.equal(await editions.count(),0,'completed elsewhere');
 console.log('PASS edition evidence is specific to the copy, restored locally, and cleared by local and remote dismissals');
 // If just one document fails to sync, do not resend the other 15.
 await page.evaluate(()=>{
  books=Array.from({length:120},(_,i)=>makeBook(2000+i));
  researchHealthBook=async book=>{calls.push(book.id);return {values:{},sources:{}}};
  window.failNextWrite=true;freshPanel();
 });
 await page.click('#healthVerify');
 await page.waitForFunction(()=>!document.querySelector('#healthVerify').disabled);
 assert.match(await page.locator('[data-review-status]').innerText(),/Sync will retry/);
 assert.equal(await page.evaluate(()=>calls.splice(0).length),120);
 const afterFailure=await page.evaluate(()=>[reads,writes]);
 assert.deepEqual(await reopen(),[]);
 assert.deepEqual(await page.evaluate(()=>[reads,writes]),[afterFailure[0],afterFailure[1]+1]);
 console.log('PASS failed manifest read keeps local results and interrupted sync retries only failed writes');
 assert.deepEqual(errors,[]);
 const sessions=require('./test-metadata-sessions-browser.cjs');
 await sessions(browser);
 if(!process.env.CHROMIUM_PATH){
  const webkit=await require('playwright').webkit.launch();
  try{await sessions(webkit)}finally{await webkit.close()}
 }
 console.log('Metadata merge passed at 360px. Genres, authors, cancellation, rollback, duplicate handling, stale edits, ordinary accept and removal verified.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
