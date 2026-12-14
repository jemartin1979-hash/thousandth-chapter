'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:375,height:805}});
  page.setDefaultTimeout(3200);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
  await page.route('**/*',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.abort());
  await page.goto('https://test.invalid/');
  await page.addStyleTag({path:'style.css'});
  await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
  await page.evaluate(async()=>{
   document.getElementById('testingNotice').remove();
   db=await openDB();cloudUser={uid:'tester'};auth={currentUser:cloudUser};cloudReady=true;
   webSubscriptionAccess={owner:'tester',plan:'annual',paidThroughMs:null,checkedAt:Date.now()};
   settings={...defaults(),theme:'Garden'};books=[];applyTheme(settings,false);
   window.confirm=()=>true;window.alert=message=>{throw Error(message)};
   commit=async()=>true;sharedLookupCandidates=ttcCatalogLookup=async()=>[];
   window.edition={key:'/books/OL12345M',title:'The Quiet Ridge',authors:[{name:'Lena Hollis'}],physical_format:'Kindle Edition',identifiers:{amazon:['B0TTC7K4M2']}};
   window.testBook=verifiedEdition(edition,{field:'amazon',value:'B0TTC7K4M2'},edition.key);
   window.attempts=0;
   fetchIdentifierEditions=async id=>{attempts++;return {rows:id.value===testBook.asin?[testBook]:[],total:1,done:true}};
   go('add');
  });
  const check=async(text,symbol)=>{
   await page.fill('#query',text);
   assert.equal(await page.locator('#queryISBNStatus').textContent(),symbol);
  };
  await page.selectOption('#lookupMode','asin');
  await check('B0TTC7K4M','✕');await check('B0TTC7K4M!','✕');await check('b0ttc7k4m2','?');
  assert.equal(await page.evaluate(()=>attempts),0);
  await page.locator('#lookup button[type=submit],.lookup-submit button').first().click();
  await page.waitForFunction(()=>document.querySelector('#queryISBNStatus').textContent==='✓');
  await check('B0TTC7K4M3','?');
  await page.locator('#lookupResults .book').first().click();
  assert.equal(await page.locator('.asin-wrap .asin-mark').textContent(),'✓');
  for(const [code,mark] of [['B0TTC7K4M3','?'],['bad!','✕'],['',''],['B0TTC7K4M2','✓']]){
   await page.fill('#f-asin',code);assert.equal(await page.locator('.asin-wrap [role=status]').textContent(),mark);
  }
  await page.fill('#bookform [name=title]','Something else');
  assert.equal(await page.locator('.asin-wrap .asin-mark').textContent(),'?');
  await page.fill('#bookform [name=title]','The Quiet Ridge');
  assert.equal(await page.locator('.asin-wrap .asin-mark').textContent(),'✓');
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:760});
   const [field,mark]=await Promise.all(['#f-asin','.asin-wrap .asin-mark'].map(selector=>page.locator(selector).boundingBox()));
   const gap=field.x+field.width-mark.x-mark.width;
   assert.ok(gap>=5&&gap<24&&Math.abs(field.y+field.height/2-mark.y-mark.height/2)<3,JSON.stringify({field,mark}));
  }
  await page.selectOption('[name=format]','Paperback');assert.equal(await page.locator('.asin-wrap').isVisible(),false);
  await page.selectOption('[name=format]','Audiobook');assert.equal(await page.locator('#asinStatus').textContent(),'?');
  await page.selectOption('[name=format]','Kindle eBook');
  await page.evaluate(()=>{closeModal();editBook(null,{title:testBook.title,author:testBook.author,format:testBook.format,owned:true});attempts=0});
  await page.fill('#f-asin','b0ttc7k4m2');
  assert.equal(await page.evaluate(()=>attempts),0);
  await page.locator('#f-asin').blur();
  await page.waitForFunction(()=>document.querySelector('#asinStatus').textContent==='✓');
  assert.equal(await page.evaluate(()=>attempts),1);
  await page.locator('#bookform').evaluate(f=>f.requestSubmit());
  await page.waitForFunction(()=>books.length===1);await page.evaluate(()=>viewBook(books[0].id));
  await page.click('#editDetails');
  assert.equal(await page.locator('#asinStatus').textContent(),'✓');
  await page.evaluate(()=>{fetchIdentifierEditions=()=>new Promise(r=>window.release=()=>r({rows:[testBook]}))});
  await page.fill('#f-asin','B0TTC7K4M3');await page.locator('#f-asin').blur();
  await page.fill('#f-asin','oops');await page.evaluate(()=>release());
  assert.equal(await page.locator('#asinStatus').textContent(),'✕');
  await page.evaluate(()=>{fetchIdentifierEditions=async()=>{throw Error('offline')}});
  await page.fill('#f-asin','B0TTC7K4M3');await page.locator('#f-asin').blur();
  assert.equal(await page.locator('#asinStatus').textContent(),'?');
  await page.evaluate(()=>{closeModal();go('add')});
  await page.selectOption('#lookupMode','asin');
  await check('B0TTC7K4M2','?');
  await page.evaluate(()=>{fetchIdentifierEditions=async()=>{throw Error('Offline')}});
  await page.locator('.lookup-submit button').click();
  await page.waitForFunction(()=>document.querySelector('#lookupResults').innerText.includes('unavailable'));
  assert.equal(await page.locator('#queryISBNStatus').textContent(),'?');
  await page.evaluate(()=>go('add'));
  await page.selectOption('#lookupMode','isbn');
  await check('9780306406157','✓');await check('9780306406158','✕');
  assert.deepEqual(errors,[]);
  console.log('PASS ASIN alignment, edition evidence, offline, stale lookups, manual entry and saved edits');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
