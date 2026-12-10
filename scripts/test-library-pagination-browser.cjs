const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const section=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
const makeBooks=(count,shared=false)=>Array.from({length:count},(_,i)=>({
 id:(shared?'shared-':'own-')+(i+1),title:'Book '+String(i+1).padStart(3,'0')+(shared?' Shared':' Own'),
 author:i<45?'Author A':'Author B',genres:['Fiction'],genre:'Fiction',series:'Series One',published:'2020',format:'Paperback',owned:true,status:'Not started',
 ...(shared?{sourceId:'reader',sourceName:'Reader Library',loanBookId:'loan-'+(i+1),loanAvailability:'available'}:{})
}));
const ownBooks=makeBooks(63),sharedBooks=makeBooks(49,true);
const helpers=src.match(/^const media=.*$/m)[0]+'\n'+src.match(/^const shareChoices=.*$/m)[0]+'\n'+
 section('function lendableCopy(','function loanActions(')+section('function normalizedGenre(','function showGenre(')+
 section('function collectionPill(','function showList(')+section('function connectedBookRow(','// Account-scoped,')+
 section('function initializePinnedHeader(){','function initializeIOSLayout(){')+
 section('function libraryMatches(','\nlet rapid=');
const mock=[
 'const $=s=>document.querySelector(s),esc=x=>String(x??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;"}[c]));',
 'let cloudUser={uid:"owner"},auth={currentUser:{uid:"owner"}},cloudReady=true,cloudBusy=false,settings={libraryName:"My Library"},librarySource="own",libraryFilters={},listMode="all",pendingGenre="";',
 'let books='+JSON.stringify(ownBooks)+';',
 'window.cacheState={connections:[{id:"reader",libraryName:"Reader Library",collections:["owned","tbr","wishlist"]}],entries:[{id:"reader",rows:'+JSON.stringify(sharedBooks)+'}],ready:true,error:false};',
 'let listeners=[];const startConnectedCache=()=>({snapshot:()=>window.cacheState,refresh:async()=>{}});',
 'function watchConnectedCache(fn){listeners.push(fn);fn()}window.notifyCache=()=>{listeners=listeners.filter(fn=>fn()!==false)};',
 'const equalCanonical=(a,b)=>JSON.stringify(a)===JSON.stringify(b),readDate=b=>b.readings?.at(-1)?.finished||"",wishlistMatchesShared=()=>false;',
 'const cover=()=>"<div class=cover></div>",ratingStars=()=>"",openLending=()=>{},openOrganization=()=>{},editBook=id=>window.edited=id;',
 'window.calls=[];window.notifications=[];const toast=text=>window.notifications.push(text),alert=text=>window.notifications.push(text);',
 'window.deferAdd=false;window.addPending=false;async function addSharedToList(b,kind,owner){window.calls.push({action:"add",id:b.id,title:b.title,kind,owner});if(window.deferAdd){window.addPending=true;await new Promise(resolve=>window.finishAdd=resolve);window.addPending=false}return "Added"}',
 'async function requestSharedLoan(b,owner){window.calls.push({action:"borrow",id:b.id,title:b.title,bookId:b.loanBookId,owner});return true}',
 'window.scrollCalls=0;const originalScrollIntoView=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(options){window.scrollCalls++;return originalScrollIntoView.call(this,options)};'
].join('\n');
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

async function check(browser,platform){
 const page=await browser.newPage({viewport:{width:375,height:740}});
 try{
  const native=platform!=='web',main='<main id="app"></main>',shell=native?'<div id="'+platform+'-scroll-shell">'+main+'</div>':main;
  await page.setContent('<!doctype html><html class="'+(native?'native-app native-'+platform:'')+'"><body><header><small>My Library</small><h1>The Thousandth Chapter</h1></header>'+shell+'<nav id="nav"><button>Home</button><button>Library</button></nav></body></html>');
  await page.addStyleTag({content:css});await page.addScriptTag({content:mock+'\n'+helpers+'\ninitializePinnedHeader();library();'});
  const pager=page.locator('.library-pagination'),pageNumber=pager.locator('.library-page-number'),range=pager.locator('.library-page-range');
  const next=()=>pager.getByRole('button',{name:'Next',exact:true}),previous=()=>pager.getByRole('button',{name:'Previous',exact:true});
  const rows=()=>page.locator('.library-page-books > .book,.library-page-books > .connected-book');
  const firstShared=()=>page.locator('.library-page-books > .connected-book').first();
  const goPage2=async()=>{await next().click();assert.equal(await pageNumber.textContent(),'Page 2 Of 3')};
  assert.equal(await pager.count(),1,'One top pager, with no bottom duplicate');
  assert.equal(await page.locator('.library-result-count + .library-pagination').count(),1);
  assert.equal(await pageNumber.textContent(),'Page 1 Of 3');assert.equal(await range.textContent(),'Showing 1–25 Of 63 Books');assert.equal(await rows().count(),25);
  assert.ok(await previous().isDisabled());assert.ok(await next().isEnabled());
  const gap=await page.evaluate(()=>{const toolbar=$('#libraryToolbar'),button=$('#clearLibraryFilters').getBoundingClientRect(),count=$('.library-result-count').getBoundingClientRect();return {gap:parseFloat(getComputedStyle(toolbar).rowGap),below:count.top-button.bottom}});
  assert.ok(Math.abs(gap.below-gap.gap)<=1,'Clear Filters has matching grid-gap space below: '+JSON.stringify(gap));
  await goPage2();assert.equal(await range.textContent(),'Showing 26–50 Of 63 Books');assert.equal(await rows().count(),25);
  await settle(page);
  const jump=await page.evaluate(platform=>{const count=$('.library-result-count').getBoundingClientRect(),header=document.querySelector('body > header').getBoundingClientRect(),shell=document.getElementById(platform+'-scroll-shell');return {countTop:count.top,contentTop:platform==='web'?header.bottom:shell.getBoundingClientRect().top}},platform);
  assert.ok(jump.countTop>=jump.contentTop-1,platform+' page jump keeps the count below the fixed header: '+JSON.stringify(jump));
  await page.locator('.library-page-books > .book').first().click();assert.equal(await page.evaluate(()=>window.edited),'own-26');
  await page.evaluate(platform=>{const scroller=platform==='web'?document.scrollingElement:document.getElementById(platform+'-scroll-shell');scroller.scrollTop+=600},platform);await settle(page);
  const sticky=await pager.evaluate((el,platform)=>{const header=document.querySelector('body > header').getBoundingClientRect(),shell=document.getElementById(platform+'-scroll-shell'),s=getComputedStyle(el),r=el.getBoundingClientRect();return {top:r.top,expected:platform==='web'?header.bottom:shell.getBoundingClientRect().top,position:s.position,background:s.backgroundColor,z:Number(s.zIndex),headerZ:Number(getComputedStyle(document.querySelector('body > header')).zIndex),overflow:document.documentElement.scrollWidth-innerWidth}},platform);
  assert.equal(sticky.position,'sticky');assert.ok(Math.abs(sticky.top-sticky.expected)<=2,platform+' pager remains beneath header: '+JSON.stringify(sticky));assert.ok(!['transparent','rgba(0, 0, 0, 0)'].includes(sticky.background));assert.ok(sticky.z<sticky.headerZ);assert.ok(sticky.overflow<=1);
  const scrollCalls=await page.evaluate(()=>window.scrollCalls);
  await page.evaluate(()=>{books[30]={...books[30],publisher:'Updated Publisher'};window.notifyCache()});
  assert.equal(await pageNumber.textContent(),'Page 2 Of 3');assert.equal(await page.evaluate(()=>window.scrollCalls),scrollCalls,'Background refresh does not scroll');
  if(native){console.log('PASS '+browser.browserType().name()+' '+platform+': one sticky library pager, balanced filter spacing, 25-book pages, visible-page edit and no refresh scroll');return}

  await next().click();assert.equal(await rows().count(),13);assert.ok(await next().isDisabled());assert.equal(await range.textContent(),'Showing 51–63 Of 63 Books');
  await page.evaluate(()=>library());assert.equal(await pageNumber.textContent(),'Page 3 Of 3','Ordinary view/save rerender preserves page');
  await page.evaluate(()=>{books=books.slice(0,40);window.notifyCache()});assert.equal(await pageNumber.textContent(),'Page 2 Of 2');assert.equal(await rows().count(),15);
  await page.evaluate(items=>{books=items;libraryFilters={};library()},ownBooks);
  await goPage2();await page.locator('#search').fill('Book 00');assert.equal(await pageNumber.textContent(),'Page 1 Of 1');assert.equal(await rows().count(),9);
  await page.getByRole('button',{name:'Clear Filters',exact:true}).click();await goPage2();await page.locator('#sort').selectOption('author');assert.equal(await pageNumber.textContent(),'Page 1 Of 3');
  await goPage2();await page.locator('#genre').selectOption('Fiction');assert.equal(await pageNumber.textContent(),'Page 1 Of 3');
  await page.locator('#librarySource').selectOption('reader');assert.equal(await pageNumber.textContent(),'Page 1 Of 2');
  await next().click();assert.equal(await rows().count(),24);assert.equal(await firstShared().locator('summary strong').textContent(),'Book 026 Shared');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).id),'shared-26','Second-page add action targets the visible book');assert.equal(await pageNumber.textContent(),'Page 2 Of 2');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Request to Borrow',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).bookId),'loan-26','Second-page borrow action targets the visible copy');
  await page.locator('#author').selectOption('Author A');await page.locator('#genre').selectOption('Fiction');await page.locator('#series').selectOption('Series One');await page.locator('#year').selectOption('2020');await next().click();
  assert.equal(await pageNumber.textContent(),'Page 2 Of 2');
  await page.evaluate(()=>{window.savedShared=window.cacheState.entries[0].rows;window.cacheState.entries[0].rows=null;window.notifyCache()});
  assert.equal(await rows().count(),0,'Pending authorization does not retain shared cards');assert.equal(await page.evaluate(()=>libraryFilters.page),2,'Temporary empty snapshot retains requested page');
  for(const [id,value] of [['author','Author A'],['genre','Fiction'],['series','Series One'],['year','2020']])assert.equal(await page.locator('#'+id).inputValue(),value,'Pending snapshot retains '+id+' filter');
  await page.evaluate(()=>{window.cacheState.entries[0].rows=window.savedShared;window.notifyCache()});assert.equal(await pageNumber.textContent(),'Page 2 Of 2');assert.equal(await rows().count(),20);
  await page.locator('#librarySource').selectOption('all');assert.equal(await pageNumber.textContent(),'Page 1 Of 5');await next().click();
  const visible=await firstShared().locator('summary strong').textContent();
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My Wishlist',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).title),visible,'Mixed own/shared page actions match its displayed subset');
  assert.equal(await pageNumber.textContent(),'Page 2 Of 5');
  await firstShared().locator('summary').click();await page.evaluate(()=>window.deferAdd=true);
  const notices=await page.evaluate(()=>window.notifications.length);
  await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();await page.waitForFunction(()=>window.addPending);
  await next().click();const afterMove=await rows().first().textContent();
  await page.evaluate(()=>window.finishAdd());await page.waitForFunction(()=>!window.addPending);
  assert.equal(await pageNumber.textContent(),'Page 3 Of 5');assert.equal(await rows().first().textContent(),afterMove);assert.equal(await page.evaluate(()=>window.notifications.length),notices,'Old-page completion cannot redraw or notify a new page');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();await page.waitForFunction(()=>window.addPending);
  await page.evaluate(()=>{window.oldNext=document.querySelector('[data-library-page=next]');cloudUser={uid:'other'};auth.currentUser=cloudUser;librarySource='own';libraryFilters={};listMode='owned';books=[];window.cacheState={connections:[],entries:[],ready:true,error:false};library();window.finishAdd();window.oldNext.click()});await page.waitForFunction(()=>!window.addPending);
  assert.equal(await pageNumber.textContent(),'Page 1 Of 1');assert.equal(await range.textContent(),'Showing 0–0 Of 0 Books');assert.equal(await rows().count(),0);assert.ok(await previous().isDisabled());assert.ok(await next().isDisabled());assert.equal(await page.evaluate(()=>libraryFilters.page),1);
  assert.equal(await page.evaluate(()=>window.notifications.length),notices,'Old-account action cannot notify the new account');
  console.log('PASS '+browser.browserType().name()+' web: page boundaries, filter/source/sort resets, pending-query restoration, refresh/shrink preservation, shared-action targeting, stale draw/account rejection and one sticky top pager');
 }finally{await page.close()}
}
(async()=>{for(const [engine,platforms] of [[chromium,['web','android']],[webkit,['web','ios']]]){const browser=await engine.launch();try{for(const platform of platforms)await check(browser,platform)}finally{await browser.close()}}})().catch(error=>{console.error(error);process.exitCode=1});
