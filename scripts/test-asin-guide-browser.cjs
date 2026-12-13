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
   await page.fill('#book-asin',code);assert.equal(await page.locator('.asin-wrap [role=status]').textContent(),mark);
  }
  await page.fill('#bookform [name=title]','Something else');
  assert.equal(await page.locator('.asin-wrap .asin-mark').textContent(),'?');
  await page.fill('#bookform [name=title]','The Quiet Ridge');
  assert.equal(await page.locator('.asin-wrap .asin-mark').textContent(),'✓');
  assert.deepEqual(await page.evaluate(()=>{
   const book=JSON.parse(JSON.stringify(testBook));
   const audio=verifiedEdition({...edition,physical_format:'Audiobook'},{field:'amazon',value:book.asin},edition.key);
   return [book,audio,{...book,asinEdition:null},{...book,asin:'B0TTC7K4M3'},{...book,author:'Other'},{...book,format:'Paperback'},{...book,isbn:'123'},{isbn:'9780306406157'}].map(healthIdentifierComplete);
  }),[true,true,false,false,false,false,false,true]);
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
  for(const free of [false,true]){
   await page.evaluate(free=>{
    mobileAccess=free?{mode:'free',owner:cloudUser.uid}:null;
    tab='more';moreTab='account';
    more();organizeMore();
   },free);
   const menu=page.locator('.manage-menu-heading button');
   await menu.click();
   await page.locator('[data-more=icons]').click();
   const guide=page.locator('.icon-guide');
   assert.ok(await guide.isVisible());assert.equal(await guide.count(),1);
   assert.equal(await page.locator('.manage-menu-heading h2').textContent(),'Manage > Icons & Badges');
   assert.equal(await page.locator('#moreTabList').isVisible(),false);
   assert.deepEqual((await guide.locator('.asin-mark').allTextContents()).slice(0,3),['✓','?','✕']);
   assert.equal(await guide.locator('.guide-row button,.guide-row a').count(),0);
   assert.equal(await guide.locator('.book-badge').count(),23);
   assert.equal(await guide.locator('[data-account-plan]').count(),4);
   const field=guide.locator('input');
   await field.fill('Advance Reader Copy');assert.equal(await guide.locator('.guide-row:visible').count(),1);
   await field.fill('yellow question mark');assert.match(await guide.innerText(),/Unverified ASIN/);
   await field.fill('headphones');assert.match(await guide.innerText(),/Reading/);
   await field.fill('nonexistent');assert.ok(await guide.locator('[role=status]').isVisible());
   await field.fill('');assert.equal(await guide.locator('details[open]').count(),2);
   await guide.locator('details').evaluateAll(groups=>groups.forEach(group=>group.open=true));
   for(const width of [320,390,768]){
    await page.setViewportSize({width,height:810});
    for(const theme of ['Garden','Midnight']){
     await page.evaluate(theme=>applyTheme({...settings,theme},false),theme);
     const overflow=await guide.evaluate(el=>[el,...el.querySelectorAll('.guide-row,dt,dd')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.textContent.slice(0,36)));
     assert.deepEqual(overflow,[],width+' '+theme+' '+overflow);
    }
   }
   await menu.click();await page.locator('[data-more=profile]').click();assert.ok(await guide.isHidden());
   await menu.click();await page.locator('[data-more=icons]').click();assert.equal(await guide.count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: ASIN states, edition matching, digital-only health credit, ISBN checks, searchable Free and Premium guide and narrow layouts');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
