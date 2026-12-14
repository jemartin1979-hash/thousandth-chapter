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
  window.lookups=0;window.coverReads=0;window.saves=0;
  window.realSearch=fetchSearchSource;
  let edition=0;
  const candidate=(title,n,extra={})=>({title,language:'English',editionKey:'/books/OL'+(++edition)+'M',author:'Em Writer',genre:'Fantasy',cover:'https://covers.openlibrary.org/b/id/'+n+'-M.jpg',...extra});
  fetchSearchSource=async()=>{
   lookups++;
   return {rows:[...['wishlist','tbr','owned'].map(k=>candidate('Shelf '+k+' (Kindle Edition)',9,{format:'Kindle eBook'})),
    candidate('Volume 2: A Novel',9),candidate('renamed',9,{isbn:'0306406152'}),candidate('Other',8,{author:'Unknown Author'}),candidate('',8),
    candidate('Blank',1),candidate('Broken',2),candidate('Placeholder',3),candidate('Next',2),candidate('Next',4,{series:'Sky',volume:21}),
    candidate('Unknown Language',7,{language:''}),candidate('Wrong Language',7,{language:'spa'}),
    candidate('Mixed Language',7,{language:['eng','fre']}),candidate('Work Only',7,{editionKey:''}),
    candidate('Second',5,{language:'ENG'}),candidate('Third',6,{language:'en'}),
    candidate('New Writer',5,{author:'Another Reader'}),candidate('Different',6,{author:'Unrelated',genre:'Other'})]};
  };
  catalogImagePixels=async url=>{
   coverReads++;if(url.includes('/7-M'))window.badCover=true;
   const n=Number(url.match(/(\d+)-M/)[1]);
   if(n===2)throw Error('offline');
   const c=document.createElement('canvas');c.width=n===1?1:120;c.height=n===1?1:180;
   const ctx=c.getContext('2d');ctx.fillStyle='#003050';ctx.fillRect(0,0,120,180);
   if(n!==3){ctx.fillStyle='#ffcc33';ctx.fillRect(5,15,96,42)}
   return readCatalogImage(c.toDataURL());
  };
  window.renderShelves=()=>{document.getElementById('app').innerHTML=homeShelfMarkup();populateHomeShelves()};
  commit=async opts=>{saves++;if(opts?.refreshView!==false)renderShelves();return !window.failSave};
  renderShelves();
 });
 const shelf=page.locator('[data-home-row]').filter({hasText:'Recommended for You'});
 assert.equal(await shelf.isVisible(),false);assert.equal(await page.evaluate(()=>lookups),0);
 await page.evaluate(()=>{books.push(fixture[19]);renderShelves()});
 await shelf.locator('.slider-caption').nth(3).waitFor();
 assert.deepEqual(await shelf.locator('.slider-caption').evaluateAll(els=>els.filter(e=>!e.closest('[aria-hidden=true]')).map(e=>e.title)),['Next','Second','Third','New Writer']);
 assert.equal(await shelf.locator('.slider-progress,.home-book-progress,.missing-cover:visible').count(),0);
 assert.ok(await shelf.locator('.dash-book').first().evaluate(el=>el.firstElementChild.classList.contains('cover-wrap')));
 const original=await page.evaluate(()=>[lookups,coverReads]);
 await page.evaluate(()=>renderShelves());await shelf.locator('.slider-caption').nth(3).waitFor();
 assert.deepEqual(await page.evaluate(()=>[lookups,coverReads]),original);
 await shelf.locator('.dash-book').first().click();assert.match(await page.locator('#modal').innerText(),/Next in the Sky series/);
 assert.deepEqual(await page.locator('.suggestion-actions button').allTextContents(),['Add To Wishlist','Add To TBR','Add To Both']);
 assert.equal(await page.evaluate(()=>!!window.badCover),false);
 const titles=()=>shelf.locator('.slider-caption').evaluateAll(els=>els.map(e=>e.title));
 const state=title=>page.evaluate(title=>books.filter(b=>b.title===title).map(b=>[b.wishlist,b.tbr,b.owned]),title);
 await page.evaluate(()=>{window.failSave=true});
 await page.click('[data-wish]');
 assert.deepEqual(await state('Next'),[]);assert.equal(await page.locator('.suggestion-actions button:enabled').count(),3);
 assert.equal((await titles())[0],'Next');
 await page.evaluate(()=>{window.failSave=false});
 await page.click('[data-wish]');
 assert.deepEqual(await state('Next'),[[true,false,false]]);
 assert.deepEqual(await titles(),['Second','Third','New Writer']);
 assert.equal(await page.evaluate(()=>books.at(-1).cover.startsWith('data:image/jpeg')),true);
 await shelf.locator('[data-row-view]').click();
 assert.deepEqual(await page.locator('.suggestion-list strong').allTextContents(),['Second','Third','New Writer']);
 await page.locator('.suggestion-list button').first().click();
 await page.click('[data-tbr]');
 assert.deepEqual(await state('Second'),[[false,true,false]]);
 assert.deepEqual(await titles(),['Third','New Writer']);
 await shelf.locator('.dash-book').first().click();await page.click('[data-both]');
 assert.deepEqual(await state('Third'),[[true,true,false]]);
 assert.deepEqual(await titles(),['New Writer']);assert.equal(await page.evaluate(()=>saves),4);
 assert.deepEqual(await page.evaluate(()=>[lookups,coverReads]),original);
 await page.evaluate(()=>renderShelves());await shelf.locator('.slider-caption').first().waitFor();
 assert.deepEqual(await titles(),['New Writer']);
 await shelf.locator('.dash-book').first().click();await page.click('[data-both]');
 assert.equal(await shelf.isVisible(),false);assert.deepEqual(await titles(),[]);
 await page.evaluate(()=>renderShelves());
 await page.evaluate(()=>deviceRecord('suggestions-v2:account/one/en'));assert.equal(await shelf.isVisible(),false);
 // Exercise the real search parser against translations of one work. Never
 // infer an edition language from its parent or select a mixed-language edition.
 const queries=await page.evaluate(async()=>{
  fetchSearchSource=realSearch;
  const calls=[];
  fetchJSON=async url=>{
   const params=new URL(url).searchParams;calls.push([params.get('q'),params.get('lang')]);
   const edition=(n,title,language)=>({key:'/books/OL'+n+'M',title,language,cover_i:n});
   return {docs:[
    {key:'/works/OL102W',title:'Work only',author_name:['Em Writer'],language:['spa'],cover_i:4},
    {key:'/works/OL103W',title:'Parent',language:['eng','spa'],author_name:['Em Writer'],editions:{docs:[
     edition(101,'A translation',['eng']),edition(102,'Un libro',['spa']),edition(103,'Unknown'),edition(104,'Mixed',['eng','spa'])
    ]}}
   ]};
  };
  settings.recommendationLanguage='es';renderShelves();
  await deviceRecord('suggestions-v2:account/one/es');await Promise.all(suggestionRequests.values());
  return calls;
 });
 await shelf.locator('.slider-caption').first().waitFor();
 assert.deepEqual(await titles(),['Un libro']);
 assert.deepEqual(queries,[['author:"Em Writer" language:spa','es'],['subject:"fantasy" language:spa','es']]);
 await shelf.locator('.dash-book').first().click();
 await page.evaluate(()=>{settings.recommendationLanguage='en'});
 await page.click('[data-wish]');assert.deepEqual(await state('Un libro'),[]);
 await page.evaluate(()=>renderShelves());await page.evaluate(()=>deviceRecord('suggestions-v2:account/one/en'));
 assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{books=fixture.slice(0,19);renderShelves()});assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{books=fixture;cloudUser.uid='two';fetchSearchSource=async()=>({rows:[]});renderShelves()});
 await page.evaluate(()=>deviceRecord('suggestions-v2:account/two/en'));assert.equal(await shelf.isVisible(),false);
 await page.evaluate(()=>{settings.hideRecommendations=true;renderShelves()});assert.equal(await shelf.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS 20 distinct read titles, account isolation, cover imports, exclusions, language-specific editions and caches, immediate Wishlist / TBR / Both removal and failed save recovery');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
