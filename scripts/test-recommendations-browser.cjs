'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
 const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:650,height:820}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}):r.abort());
 await page.goto('https://test.invalid/');await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(async()=>{
  document.getElementById('testingNotice').remove();db=await openDB();
  cloudUser={uid:'one'};auth={currentUser:cloudUser};cloudReady=true;webSubscriptionAccess={owner:'one',plan:'annual',paidThroughMs:null};
  settings={...defaults(),bookSliderDisplay:'cover',homeRows:[{source:'own',kind:'reading'}]};
  window.fixture=Array.from({length:20},(_,i)=>({id:'b'+i,title:'Volume '+i,author:'Em Writer',series:'Sky',volume:i+1,status:'Finished',format:i===19?'Audiobook':'Paperback',readings:[{finished:'2026-01-'+String(i+1).padStart(2,'0')}],genre:'Fantasy'}));
  books=[...fixture.slice(0,19),{...fixture[2],format:'Audiobook',isbn:'9780306406157'},...['wishlist','tbr','owned'].map(k=>({id:k,title:'Shelf '+k,[k]:true,format:'Paperback'}))];
  window.lookups=0;window.coverReads=0;
  const candidate=(title,n,extra={})=>({title,author:'Em Writer',genre:'Fantasy',cover:'https://covers.openlibrary.org/b/id/'+n+'-M.jpg',...extra});
  fetchSearchSource=async()=>{
   lookups++;
   return {rows:[...['wishlist','tbr','owned'].map(k=>candidate('Shelf '+k+' (Kindle Edition)',9,{format:'Kindle eBook'})),
    candidate('Volume 2: A Novel',9),candidate('renamed',9,{isbn:'0306406152'}),candidate('Other',8,{author:'Unknown Author'}),candidate('',8),
    candidate('Blank',1),candidate('Broken',2),candidate('Placeholder',3),candidate('Next',2),candidate('Next',4,{series:'Sky',volume:21}),
    candidate('New Writer',5,{author:'Another Reader'}),candidate('Different',6,{author:'Unrelated',genre:'Other'})]};
  };
  catalogImagePixels=async url=>{
   coverReads++;
   const n=Number(url.match(/(\d+)-M/)[1]);
   if(n===2)throw Error('offline');
   const c=document.createElement('canvas');c.width=n===1?1:120;c.height=n===1?1:180;
   const ctx=c.getContext('2d');ctx.fillStyle='#003050';ctx.fillRect(0,0,120,180);
   if(n!==3){ctx.fillStyle='#ffcc33';ctx.fillRect(5,15,96,42)}
   return readCatalogImage(c.toDataURL());
  };
  window.renderShelves=()=>{document.getElementById('app').innerHTML=homeShelfMarkup();populateHomeShelves()};
  commit=async()=>{renderShelves();return true};renderShelves();
 });
 const shelf=page.locator('[data-home-row]').filter({hasText:'Recommended for You'});
 assert.equal(await shelf.isVisible(),false);assert.equal(await page.evaluate(()=>lookups),0);
 await page.evaluate(()=>{books.push(fixture[19]);renderShelves()});
 await shelf.locator('.slider-caption').nth(3).waitFor();
 assert.deepEqual(await shelf.locator('.slider-caption').evaluateAll(els=>els.filter(e=>!e.closest('[aria-hidden=true]')).map(e=>e.title)),['Next','Shelf wishlist (Kindle Edition)','Shelf tbr (Kindle Edition)','New Writer']);
 assert.equal(await shelf.locator('.slider-progress,.home-book-progress,.missing-cover:visible').count(),0);
 assert.ok(await shelf.locator('.dash-book').first().evaluate(el=>el.firstElementChild.classList.contains('cover-wrap')));
 const original=await page.evaluate(()=>[lookups,coverReads]);
 await page.evaluate(()=>renderShelves());await shelf.locator('.slider-caption').nth(3).waitFor();
 assert.deepEqual(await page.evaluate(()=>[lookups,coverReads]),original);
 await shelf.locator('.dash-book').first().click();assert.match(await page.locator('#modal').innerText(),/Next in the Sky series/);
 await page.click('[data-wish]');
 await shelf.locator('.dash-book').first().click();
 assert.equal(await page.locator('[data-wish]').innerText(),'View in Wishlist');
 await page.click('[data-wish]');await page.waitForSelector('#editDetails');
 await page.evaluate(()=>closeModal());
 assert.equal(await page.evaluate(()=>books.filter(x=>x.title==='Next').length),1);
 await shelf.locator('.dash-book').nth(2).click();
 assert.equal(await page.locator('[data-wish]').innerText(),'View in TBR');
 await page.evaluate(()=>closeModal());
 assert.equal(await page.evaluate(()=>{const b=books.at(-1);return b.wishlist&&!b.owned&&b.title==='Next'&&b.author==='Em Writer'&&b.cover.startsWith('data:image/jpeg')}),true);
 await page.evaluate(()=>{books.push({title:'NEW WRITER!',owned:true,tbr:true},{title:'Next',owned:true,format:'Audiobook'},{title:'Shelf wishlist',status:'Finished'},{title:'Shelf tbr',readings:[{finished:'2025-05-01'}]});renderShelves()});
 await page.evaluate(()=>deviceRecord('suggestions-v1:account/one'));assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{books=fixture.slice(0,19);renderShelves()});assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{books=fixture;cloudUser.uid='two';fetchSearchSource=async()=>({rows:[]});renderShelves()});
 await page.evaluate(()=>deviceRecord('suggestions-v1:account/two'));assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{settings.hideRecommendations=true;renderShelves()});assert.equal(await shelf.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS 20 distinct read titles, account isolation, cover imports, exclusions, caption-only slider, cached refreshes and Wishlist');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
