'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0];
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
async function metadataSessions(browser){
 const first=await browser.newContext({viewport:{width:768,height:970}});
 const second=await browser.newContext({viewport:{width:390,height:820}});
 const errors=[];
 const initial=Array.from({length:545},(_,i)=>({id:'copy'+i,owned:true,title:i===23?'Red hill':'Title '+i,author:'Jamie McGuire',published:'2020',format:'Paperback',readings:[],notes:'Private'}));
 const user='test-owner',prefix='users/'+user+'/',prefs=prefix+'preferences/library';
 const server=new Map(initial.map(book=>[prefix+'books/'+book.id,book]));
 const path=i=>prefix+'books/copy'+i;
 const calls=[],reads=[],writes=[];
 let failNext=false,failManifest=false;
 // Transactions use actual TTC save code against isolated document snapshots.
 // Two independent browser contexts share only the simulated remote store.
 async function open(context){
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.exposeFunction('catalog',id=>{
   calls.push(id);
   const n=Number(id.slice(4));
   const values=n<29||n===545?{pages:368}:n===29?{language:'English'}:n===546?{series:'A Series'}:{};
   return {values,sources:{pages:'TTC Catalog'},edition:false,editionMatched:true};
  });
  await page.exposeFunction('serverRead',key=>{
   if(!key.startsWith(prefix))throw Error('Wrong owner');
   reads.push(key);return server.get(key)??null;
  });
  await page.exposeFunction('getReviewDocs',(collection,ids)=>{
   assert.equal(collection,prefix+'metadataReviewsV1');
   return [...server].filter(([key])=>key.startsWith(collection+'/')&&(!ids||ids.includes(key.split('/').pop())))
    .map(([key,row])=>{reads.push(key);return row});
  });
  await page.exposeFunction('persist',changes=>{
   if(failNext){failNext=false;throw Error('Temporary save failure')}
   for(const {key,data,merge} of changes){
    assert.ok(key.startsWith(prefix));
    if(failManifest&&key.includes('metadataReviewsV1'))throw Error('Manifest write failed');
    const row=merge?{...server.get(key),...data}:data;
    for(const field in row)if(row[field]==='__DELETE__')delete row[field];
    writes.push(key);server.set(key,row);
   }
  });
  await page.goto('https://test.invalid/');
  await page.addStyleTag({path:'style.css'});
  await page.addScriptTag({content:source});
  const baseline=[...server].filter(([key])=>key.startsWith(prefix+'books/')).map(([,book])=>Object.fromEntries(Object.entries(book).reverse()));
  await page.evaluate(async({user,baseline,preferences})=>{
   document.getElementById('testingNotice').remove();db=await openDB();
   cloudUser={uid:user};auth={currentUser:cloudUser};cloudReady=true;store={};
   webSubscriptionAccess={owner:user,plan:'annual',paidThroughMs:null,checkedAt:Date.now()};
   window.alert=message=>{throw Error('Blocking alert: '+message)};
   scheduleCatalogIndex=()=>{};researchHealthBook=book=>catalog(book.id);
   sdk={
    collection:(_,...parts)=>parts.join('/'),doc:(base,...parts)=>typeof base==='string'?[base,...parts].join('/'):parts.join('/'),
    documentId:()=>'__name__',where:(_,op,ids)=>ids,query:(path,ids)=>({path,ids}),
    getDocsFromServer:async q=>({docs:(await getReviewDocs(q.path||q,q.ids)).map(row=>({data:()=>row}))}),
    setDoc:(key,data,options)=>persist([{key,data,merge:options?.merge}]),
    deleteField:()=>'__DELETE__',
    runTransaction:async(_,callback)=>{
     const changes=[];
     const result=await callback({
      get:async key=>{const data=await serverRead(key);return {id:key.split('/').pop(),exists:()=>data!==null,data:()=>data}},
      set:(key,data,options)=>changes.push({key,data,merge:options?.merge}),
      update:(key,data)=>changes.push({key,data,merge:true})
     });
     if(changes.length)await persist(changes);
     return result;
    }
   };
   adopt({books:baseline,settings:{...defaults(),...preferences}});
   document.querySelector('#app').replaceChildren();healthPanel()
  },{user,baseline,preferences:server.get(prefs)||{}});
  await page.click('#healthVerify');await page.waitForFunction(()=>!document.querySelector('#healthVerify').disabled,null,{timeout:45000});
  return page
 }
 const row=(page,n)=>page.locator('.ttc-metadata-suggestion').filter({has:page.getByText(n===23?'Red hill':'Title '+n,{exact:true})});
 const act=async(page,n,button='accept')=>{
  await row(page,n).locator('[data-'+button+']').click();
  await page.click('.ttc-metadata-confirm [data-yes]');
  await page.waitForSelector('.ttc-metadata-confirm',{state:'detached'});
 };
 const counts=page=>page.locator('[data-review-counts] strong').allTextContents();
 try{
  let page=await open(first);
  assert.equal(calls.splice(0).length,545);
  const afterScan=[reads.length,writes.length];
  server.get(path(38)).currentPage=97;server.get(path(39)).cover='updated cover';
  await page.close();
  page=await open(first);
  assert.deepEqual(calls,[],'restart must use IndexedDB');
  assert.equal(writes.length,afterScan[1]);assert.ok(reads.length-afterScan[0]<=16);
  const phone=await open(second);
  assert.deepEqual(calls,[],'second device must use synced reviews');
  assert.deepEqual(await counts(phone),['30','0','0','0']);
  for(let i=0;i<12;i++)await act(page,i);
  for(let i=12;i<23;i++)await act(page,i,'remove');
  assert.deepEqual(await counts(page),['7','12','11','0']);
  // Reproduce a long review with stale snapshots and updates from other clients.
  server.get(path(23)).notes='New note from the other device';
  reads.length=0;
  await act(page,23);
  assert.equal(server.get(path(23)).pages,368,'a private note cannot block a Page Count edit');
  assert.equal(server.get(path(23)).notes,'New note from the other device');
  assert.deepEqual(reads.filter(k=>k.includes('/books/')),[path(23)]);
  assert.deepEqual(await counts(page),['6','13','11','0']);
  assert.equal(await page.evaluate(()=>cloudBase.books.find(b=>b.id==='copy23').notes),'New note from the other device');
  server.get(path(24)).pages=402;
  await act(page,24);
  assert.equal(server.get(path(24)).pages,402,'never silently overwrite the same field');
  assert.match(await row(page,24).innerText(),/402/);
  assert.deepEqual(await counts(page),['6','13','11','0']);
  await act(page,24);
  assert.equal(server.get(path(24)).pages,368);
  server.delete(path(25));await act(page,25);
  assert.ok(!server.has(path(25)));assert.equal(await row(page,25).count(),0);
  server.get(path(26)).pages=368;
  const priorWrites=writes.length;
  await act(page,26);
  assert.ok(!writes.slice(priorWrites).includes(path(26)),'identical remote value needs no write');
  assert.equal(await row(page,26).count(),0);
  failNext=true;await act(page,27);
  assert.equal(server.get(path(27)).pages,undefined);
  assert.equal(await row(page,27).count(),1);
  assert.equal(await page.evaluate(()=>books.find(b=>b.id==='copy27').pages),undefined);
  await act(page,27);
  assert.equal(server.get(path(27)).pages,368);
  // An independent settings edit must survive a dismissal from a stale device.
  const previous=structuredClone(server.get(prefs).metadataDismissals);
  await act(phone,28,'remove');
  assert.deepEqual(server.get(prefs).metadataDismissals.slice(0,previous.length),previous);
  assert.equal(server.get(prefs).metadataDismissals.length,previous.length+1);
  await phone.close();await page.close();
  const again=await open(first);
  assert.deepEqual(calls,[]);
  assert.deepEqual(await counts(again),['1','0','0','0']);
  failManifest=true;
  await act(again,29);
  assert.equal(server.get(path(29)).language,'English');
  const sync=again.locator('[data-retry-sync]');
  assert.equal(await sync.isVisible(),true);
  failManifest=false;await sync.click();await sync.waitFor({state:'hidden'});
  assert.match(await again.locator('[data-review-status]').innerText(),/history synced/i);
  await again.close();
  const completed=await open(second);
  assert.deepEqual(calls,[]);assert.deepEqual(await counts(completed),['0','0','0','0']);
  await completed.close();
  // New books get their own checks. If the copy changes during review,
  // refresh only that copy and discard the stale confirmation.
  for(const i of [545,546])server.set(path(i),{...initial[0],id:'copy'+i,title:'Title '+i});
  const extra=await open(second);
  assert.deepEqual(calls.splice(0),['copy545','copy546']);
  server.get(path(545)).isbn='9780306406157';
  await act(extra,545);
  assert.deepEqual(calls.splice(0),['copy545']);
  assert.equal(server.get(path(545)).pages,undefined);
  await act(extra,545);
  assert.equal(server.get(path(545)).pages,368);
  assert.equal(server.get(path(545)).isbn,'9780306406157');
  const existing={id:'other',kind:'series',name:'Unrelated',members:[]};
  server.get(prefs).seriesSets=[existing];
  await act(extra,546);
  assert.equal(server.get(path(546)).series,undefined);
  assert.deepEqual(server.get(prefs).seriesSets,[existing]);
  await act(extra,546);
  assert.equal(server.get(path(546)).series,'A Series');
  assert.deepEqual(server.get(prefs).seriesSets[0],existing);
  assert.equal(server.get(prefs).seriesSets[1].members[0].bookId,'copy546');
  assert.deepEqual(calls,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS',browser.browserType().name(),'545 books across cold restarts and devices, 12 accepts + 11 removals, changed notes, competing page counts, deletion, retry, and concurrent dismissals');
 }finally{await first.close();await second.close()}
}
module.exports=metadataSessions;
if(require.main===module)(async()=>{
 const browser=await require('playwright').chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{await metadataSessions(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
