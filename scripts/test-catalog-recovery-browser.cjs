'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']}:{});try{
 const page=await browser.newPage({viewport:{width:390,height:810}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.goto('https://test.invalid/');await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 // A real v1 database with unopened accounts, outstanding scans and drafts.
 const kept={id:'old',title:'Old title',status:'Reading',wishlist:true,rating:4,notes:'Next up',readings:[{note:'High priority'}]};
 const old={...kept,priority:'High',condition:'Good'},revision=7;
 const oldStates={
  library:{books:[old],settings:{priority:'unrelated preference',condition:'unrelated setting'}},
  'free-library-v1:inactive':{revision,books:[old],staged:{books:[old]},receipt:'abc'},
  'retained-v1:previous':{books:[old],localChanges:[{id:'old',keys:['priority','condition','notes']},{id:'only',keys:['condition']}]},
  'offline-v1:inactive':{snapshot:{books:[old],bookCursor:{count:1}},pending:[old],draftsV122:{old:{base:old,changes:{priority:'Low',condition:'Poor',title:'Edit'}}}},
  'shared-library-cache-v1:inactive':[['shared',{rows:[old]}]],
  'other-v1:key':{books:[old]}
 };
 const migrated=await page.evaluate(async states=>{
  await new Promise((resolve,reject)=>{
   const request=indexedDB.open('thousandth-chapter',1);
   request.onupgradeneeded=()=>{
    const store=request.result.createObjectStore('state');
    for(const [key,value] of Object.entries(states))store.put(value,key);
   };
   request.onsuccess=()=>{request.result.close();resolve()};
   request.onerror=()=>reject(request.error);
  });
  db=await openDB();db.close();db=await openDB();
  const values={};
  for(const key of Object.keys(states))values[key]=await deviceRecord(key);
  db.close();
  const raw=states.library.books[0];
  return {values,backup:withoutRetiredBookFields(raw),transfer:transferBook(raw,raw,['priority','condition']),
          csv:libraryCsv([raw]).split('\r\n')[0]};
 },oldStates);
 assert.deepEqual(migrated.values,{
  library:{books:[kept],settings:oldStates.library.settings},
  'free-library-v1:inactive':{revision,books:[kept],staged:{books:[kept]},receipt:'abc'},
  'retained-v1:previous':{books:[kept],localChanges:[{id:'old',keys:['notes']}]},
  'offline-v1:inactive':{snapshot:{books:[kept],bookCursor:{count:1}},pending:[kept],draftsV122:{old:{base:kept,changes:{title:'Edit'}}}},
  'shared-library-cache-v1:inactive':[['shared',{rows:[kept]}]],
  'other-v1:key':{books:[old]}
 });
 assert.deepEqual(migrated.backup,kept);
 assert.ok(!Object.hasOwn(migrated.transfer,'priority'));
 assert.ok(!Object.hasOwn(migrated.transfer,'condition'));
 assert.doesNotMatch(migrated.csv,/priority|condition/i);
 console.log('PASS: device upgrade removes retired book data from retained, staged, cached and pending records, preserving unrelated values');
 await page.evaluate(async()=>{
  document.getElementById('testingNotice').remove();
  db=await openDB();cloudUser={uid:'A'};auth={currentUser:cloudUser};cloudReady=true;
  webSubscriptionAccess={owner:'A',plan:'annual',paidThroughMs:null};
  settings=defaults();books=[];window.confirm=()=>true;window.alert=msg=>{throw Error(msg)};
  commit=async()=>true;sharedLookupCandidates=ttcCatalogLookup=async()=>[];
  window.testISBN='9780141439518';window.expectedCover='https://images.penguinrandomhouse.com/cover/'+testISBN;
  window.book={title:'Pride and Prejudice',author:'Jane Austen',isbn:testISBN,format:'Paperback',pages:480,owned:true};
  window.calls=[];window.requests=[];
  window.fetch=async u=>{
   const url=new URL(u);calls.push(u);
   if(url.hostname==='www.googleapis.com')return {ok:false,status:429};
   if(url.hostname==='books.google.com')return {ok:true,json:async()=>({feed:{'openSearch$totalResults':{$t:'1'},entry:[
    {'dc$title':[{$t:book.title}],'dc$creator':[{$t:book.author}],'dc$identifier':[{$t:'ISBN:'+testISBN}]}]}})};
   if(url.hostname==='openlibrary.org')return {ok:false,status:403};
   throw Error('Unexpected lookup');
  };
  window.realInspect=inspectCatalogCover;
  inspectCatalogCover=async url=>{requests.push(url);if(url!==expectedCover)return null;
   await new Promise(resolve=>{window.resumeCover=resolve});return {url,size:150000,frame:null}};
  tab='add';add();
  await lookup(testISBN,'isbn');
 });
 assert.doesNotMatch(await page.innerText('#lookupResults'),/could not|unavailable|incomplete|so far/i);
 assert.equal(await page.evaluate(()=>calls.some(u=>u.includes('www.googleapis.com'))),false);
 await page.locator('#lookupResults .book').click();
 await page.evaluate(()=>{
  document.querySelector('#bookform').requestSubmit();
  if(books.length)throw Error('Saved before image validation');
  resumeCover();
 });
 await page.waitForFunction(()=>books.length===1);
 assert.equal(await page.evaluate(()=>books[0].cover===expectedCover),true);
 assert.equal(await page.evaluate(()=>requests.filter(u=>u===expectedCover).length),1);
 await page.evaluate(async()=>{
  window.TTC_GOOGLE_BOOKS_API_KEY='fixture-key';calls=[];books=[];add();
  window.resumeCover=null;
  inspectCatalogCover=async url=>{
   if(url!==expectedCover)return null;
   await new Promise(resolve=>{window.resumeCover=resolve});return {url,size:150000,frame:null};
  };
  quickReview({...book,cover:'https://covers.openlibrary.org/b/id/42-L.jpg'},true);
 });
 await page.waitForFunction(()=>!!window.resumeCover);
 await page.locator('#quickOwned').check();
 await page.locator('#quickFinish').click();
 assert.equal(await page.evaluate(()=>books.length),0);
 await page.evaluate(()=>resumeCover());await page.waitForFunction(()=>books.length===1);
 assert.equal(await page.evaluate(()=>books[0].cover===expectedCover),true);
 await page.evaluate(async()=>{
  books=[];add();window.resumeCover=null;
  editBook(null,book,false,true);
  document.querySelector('#f-isbn').value='9780980200447';
  document.querySelector('#f-isbn').dispatchEvent(new Event('input',{bubbles:true}));
  if(window.resumeCover)resumeCover();
  inspectCatalogCover=async()=>null;
 });
 await page.waitForTimeout(500);
 assert.equal(await page.locator('#coverPreview img').count(),0);
 await page.evaluate(async()=>{
  closeModal();add();calls=[];googleBooksRetryAt=0;await lookup(testISBN,'isbn');await lookup(testISBN,'isbn');
 });
 assert.equal(await page.evaluate(()=>calls.filter(u=>u.includes('www.googleapis.com')).length),1);
 assert.doesNotMatch(await page.innerText('#lookupResults'),/could not|unavailable|incomplete/i);
 const result=await page.evaluate(async()=>{
  calls=[];
  const privateCopy={...book,id:'device-only',added:'2026-12-01',cover:'data:image/png;base64,private',price:20,notes:'private',rating:4,signaturePhoto:'private',readings:[{notes:'private'}]};
  cloudBase={books:[privateCopy,{...privateCopy,id:'another'}, {...privateCopy,demo:true,id:'demo'}, {...privateCopy,sourceId:'connected',id:'shared'}],settings};
  catalogAction=async(name,data)=>{
   if(name==='ttcCatalogReview')return {trusted:false};
   calls.push(data);return {processed:data.editions.length,matches:data.editions.map(e=>e.isbn)};
  };
  await indexCatalogEditions('A');
  const first=manualMatchingLinks(privateCopy);
  privateCopy.title='My personal label';privateCopy.pages=490;privateCopy.isbn='9780980200447';
  catalogLinkState.links.clear();
  await indexCatalogEditions('A');
  const second=manualMatchingLinks(privateCopy);
  cloudUser={uid:'B'};const other=manualMatchingLinks(privateCopy);
  return {calls,first,second,other};
 });
 assert.deepEqual(result.first,[{source:'catalog',id:'9780141439518'}]);
 assert.deepEqual(result.second,result.first);
 assert.deepEqual(result.other,[]);
 assert.deepEqual(result.calls,[{editions:[{isbn:'9780141439518',title:'Pride and Prejudice',author:'Jane Austen',format:'Paperback',pages:480}]}]);
 // The other accounts recheck only after the delay and get their own
 // stable links when another account has completed the threshold.
 const recheck=await page.evaluate(async()=>{
  auth.currentUser=cloudUser;
  cloudBase={books:[{...book,id:'new',added:'2026-12-02'}],settings};
  let roles=0,submits=0,checks=0;
  catalogAction=async(name,data)=>{
   if(name==='ttcCatalogReview'){roles++;return {trusted:false}}
   if(data.checkOnly)checks++;else submits++;
   return {processed:1,matches:[data.checkOnly?testISBN:null]};
  };
  await indexCatalogEditions('B');await indexCatalogEditions('B');
  await deviceRecord('catalog-matches-v2:B',state=>({...state,pending:state.pending.map(([h])=>[h,1])}));
  await indexCatalogEditions('B');
  return {roles,submits,checks,links:manualMatchingLinks(cloudBase.books[0])};
 });
 assert.deepEqual(recheck,{roles:1,submits:1,checks:1,links:result.first});
 const crossref=await page.evaluate(async()=>{
  const edition={title:[book.title],author:[{given:'Jane',family:'Austen'}],type:'book',ISBN:[testISBN]};
  window.fetch=async()=>({ok:true,json:async()=>({message:{items:[
   {...edition,type:'book-chapter',title:['Introduction']},
   {...edition,ISBN:['9780980200447'],title:['Different edition']},
   edition
  ]}})});
  return (await crossrefEdition(testISBN)).rows.map(b=>b.title);
 });
 assert.deepEqual(crossref,['Pride and Prejudice']);
 const recovery=await page.evaluate(async()=>{
  const edition={key:'/books/OL123M',title:book.title,isbn:['0141439513']};
  const work={author_name:[book.author],editions:{docs:[
   {...edition,key:'/books/OL124M',title:'Wrong edition',isbn:['9780980200447']},edition
  ]}};
  let attempts=[],limited=false;
  window.fetch=async u=>{
   const url=new URL(u);
   if(url.hostname==='openlibrary.org'){
    attempts.push([url.pathname,url.searchParams.get('isbn')]);
    if(url.pathname==='/api/books')return {ok:false,status:limited?429:404};
    if(url.pathname==='/search.json')return {ok:true,json:async()=>({numFound:1,docs:[work]})};
   }
   if(url.hostname==='api.crossref.org')return {ok:true,json:async()=>({message:{items:[]}})};
   return {ok:true,json:async()=>({feed:{'openSearch$totalResults':{$t:'0'},entry:[]}})};
  };
  catalogRetryAt.clear();cloudBase={books:[],settings};books=[];
  sharedLookupCandidates=ttcCatalogLookup=async()=>[];
  tab='add';add();await lookup(testISBN,'isbn');
  const matches=activeBookSearch.results.map(b=>[b.title,b.isbn]);
  const first=attempts;attempts=[];
  const prefill=await sharedBookPrefill({book:{isbn:testISBN,title:book.title},source:{}});
  const shared=attempts;attempts=[];
  const evidence=await researchHealthBook({isbn:testISBN,title:book.title,format:'Paperback'});
  const metadata=attempts;attempts=[];
  limited=true;await lookup(testISBN,'isbn');
  return {matches,first,shared,author:prefill.author,metadata,verifiedAuthor:evidence?.values?.author,limited:attempts};
 });
 const paths=[['/api/books',null],['/search.json','9780141439518']];
 assert.deepEqual(recovery,{matches:[['Pride and Prejudice','9780141439518']],first:paths,shared:paths,
  author:'Jane Austen',metadata:paths,verifiedAuthor:'Jane Austen',limited:[paths[0]]});
 assert.deepEqual(errors,[]);
 console.log('PASS catalog fallback, single and rapid save races, stale ISBN, automatic matching, private fields and account isolation');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
