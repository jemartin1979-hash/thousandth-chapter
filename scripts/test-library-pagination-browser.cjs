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
const mixedBooks=makeBooks(545).map((book,i)=>i<493?{...book,language:'English',signed:true}:
 {id:book.id,title:book.title,author:book.author,owned:false,...[{wishlist:true},{tbr:true},{borrowed:true},{}][i%4]});
const helpers=section('function go(t,section)','const dashPaths=')+section('function showList(m)','function normalizedGenre(')+
 section('function showGenre(','let librarySource=')+src.match(/^const media=.*$/m)[0]+'\n'+src.match(/^const shareChoices=.*$/m)[0]+'\n'+
 section('function lendableCopy(','function loanActions(')+section('function normalizedGenre(','function showGenre(')+
 section('function cleanISBN(','let googleBooksRetryAt=')+section('function discoveryIdentity(','async function addSharedToList(')+
 section('function bookCompletionPercent(','function homeBookProgress(')+section('const badgeSymbols=','function showList(')+section('function connectedBookRow(','// Account-scoped,')+
 section('function initializePinnedHeader(){','function initializeIOSLayout(){')+
 section('function libraryMatches(','\nlet rapid=');
const mock=[
 'const $=s=>document.querySelector(s),esc=x=>String(x??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;"}[c]));',
 'let cloudUser={uid:"owner"},auth={currentUser:{uid:"owner"}},cloudReady=true,cloudBusy=false,settings={libraryName:"My Library"},librarySource="own",libraryFilters={};',
 'let tab="library";const render=()=>library(),stopScan=()=>{},isIOSNative=()=>false,isAndroidNative=()=>false,allowProfileNavigation=()=>true,allowNotificationNavigation=()=>true;',
 'let books='+JSON.stringify(mixedBooks)+';',
 'window.cacheState={connections:[{id:"reader",direction:"incoming",status:"accepted",libraryName:"Reader Library",collections:["owned","tbr","wishlist"],profile:{firstName:"Alice",lastName:"Reader"}}],entries:[{id:"reader",rows:'+JSON.stringify(sharedBooks)+'}],ready:true,error:false};',
 'let listeners=[];const startConnectedCache=()=>({snapshot:()=>window.cacheState,refresh:async()=>{}});',
 'function watchConnectedCache(fn){listeners.push(fn);fn()}window.notifyCache=()=>{listeners=listeners.filter(fn=>fn()!==false)};',
 'const equalCanonical=(a,b)=>JSON.stringify(a)===JSON.stringify(b),readDate=b=>b.readings?.at(-1)?.finished||"";',
 'const cover=()=>"<div class=cover></div>",ratingStars=()=>"",openLending=()=>{},openOrganization=()=>{},editBook=id=>window.edited=id;',
 'window.calls=[];window.notifications=[];const toast=text=>window.notifications.push(text),alert=text=>window.notifications.push(text);',
 'window.deferAdd=false;window.addPending=false;async function addSharedToList(b,kind,owner){window.calls.push({action:"add",id:b.id,title:b.title,kind,owner});if(window.deferAdd){window.addPending=true;await new Promise(resolve=>window.finishAdd=resolve);window.addPending=false}return "Added"}',
 'async function requestSharedLoan(b,owner){window.calls.push({action:"borrow",id:b.id,title:b.title,bookId:b.loanBookId,owner});return true}',
 'window.scrollCalls=0;window.lastScrollTarget="";const originalScrollIntoView=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(options){window.scrollCalls++;window.lastScrollTarget=this.id||this.className;return originalScrollIntoView.call(this,options)};'
].join('\n');
const settle=async page=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.waitForTimeout(650)};

async function checkLibraryDefaults(page){
 const select=(id,value)=>page.locator('#'+id).selectOption(value);
 const count=()=>page.locator('.library-page-range').textContent({timeout:3000});
 const defaults=async(source,total)=>{
  const selections=await page.locator('#libraryToolbar select,#libraryToolbar input').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.id,n.value])));
  assert.deepEqual(selections,{search:'',mode:'all',sort:'title',genre:'',series:'',format:'',year:'',feature:'',...(source==='own'?{status:''}:{}),language:''});
  assert.equal(await page.locator('#mode option:checked').textContent(),'All Books');
  assert.equal(await page.locator('#librarySource').inputValue(),source);
  assert.equal(await count(),'Showing 1–25 Of '+total+' Books');
 };
 await defaults('own',545);
 await select('mode','owned');
 assert.equal(await count(),'Showing 1–25 Of 493 Books');
 await page.fill('#search','Book');
 for(const [id,value] of Object.entries({sort:'author',genre:'Fiction',series:'Series One',format:'physical',year:'2020',feature:'signed',status:'Not started',language:'English'}))await select(id,value);
 await page.locator('[data-library-page="2"]').click();
 await page.evaluate(()=>library());
 assert.equal(await count(),'Showing 26–50 Of 493 Books','Rerender preserves deliberate filters and page');
 await page.locator('#clearLibraryFilters').click();
 await defaults('own',545);
 await select('mode','owned');
 await select('librarySource','reader');
 await defaults('reader',49);
 await select('librarySource','all');
 await defaults('all',594);
 await select('librarySource','own');
 await defaults('own',545);
 await page.evaluate(()=>showGenre('Uncategorized'));
 assert.equal(await count(),'Showing 1–25 Of 52 Books','A genre shortcut does not implicitly require ownership');
 await page.evaluate(()=>showList('wishlist'));
 assert.equal(await page.locator('#mode').inputValue(),'wishlist');
 assert.equal(await page.locator('.library-page-books > .book').count(),13);
 await page.evaluate(()=>go('library'));
 await defaults('own',545);
 await page.evaluate(()=>go('library',{source:'reader',filters:{matchSharedOnly:true,matchAuthorKey:'author a'}}));
 assert.equal(await count(),'Showing 1–25 Of 45 Books');
 await page.locator('#clearLibraryFilters').click();
 await defaults('reader',49);
 await page.evaluate(items=>{books=items;go('library',{source:'own'})},ownBooks);
}

async function check(browser,platform){
 const page=await browser.newPage({viewport:{width:375,height:740}});
 try{
  const native=platform!=='web',main='<main id="app"></main>',shell=native?'<div id="'+platform+'-scroll-shell">'+main+'</div>':main;
  await page.setContent('<!doctype html><html class="'+(native?'native-app native-'+platform:'')+'"><body><header><small>My Library</small><h1>The Thousandth Chapter</h1></header>'+shell+'<nav id="nav"><button>Home</button><button>Library</button></nav></body></html>');
  await page.addStyleTag({content:css});await page.addScriptTag({content:mock+'\n'+helpers+'\ninitializePinnedHeader();library();'});
  await checkLibraryDefaults(page);
  console.log('PASS '+browser.browserType().name()+' '+platform+' Library defaults, 545 total and 493 owned, clearing, shortcuts and source switches');
  const pager=page.locator('.library-pagination'),pageNumber=pager.locator('.library-page-numbers button[aria-current="page"]'),range=pager.locator('.library-page-range');
  const next=()=>pager.getByRole('button',{name:'Next',exact:true}),previous=()=>pager.getByRole('button',{name:'Previous',exact:true});
  const rows=()=>page.locator('.library-page-books > .book,.library-page-books > .connected-book');
  const firstShared=()=>page.locator('.library-page-books > .connected-book').first();
  const goPage2=async()=>{await next().click();assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 3')};
  assert.equal(await pager.count(),1,'One top pager, with no bottom duplicate');
  assert.equal(await page.locator('#results > .library-pagination:first-child').count(),1,'Pagination is the first results content');
  assert.equal(await page.locator('.library-result-count,.library-page-number').count(),0,'Removed result count and old page label leave no empty elements');
  assert.doesNotMatch(await page.locator('#app').textContent(),/Filters Returned/);
  assert.equal(await page.locator('#valuation,#dateAdded,.v122-filter-presets').count(),0,'Removed filter controls do not render');
  assert.equal(await page.locator('#search').getAttribute('autocorrect'),'off');assert.equal(await page.locator('#search').getAttribute('autocapitalize'),'off');assert.equal(await page.locator('#search').getAttribute('spellcheck'),'false');
  assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 3');assert.equal(await range.textContent(),'Showing 1–25 Of 63 Books');assert.equal(await rows().count(),25);
  assert.equal(await range.getAttribute('role'),'status');assert.equal(await range.getAttribute('aria-live'),'polite');
  assert.deepEqual(await pager.locator('.library-page-numbers button').allTextContents(),['1','2','3']);
  assert.ok(await previous().isDisabled());assert.ok(await next().isEnabled());
  const gap=await page.evaluate(()=>{const button=$('#clearLibraryFilters').getBoundingClientRect(),pager=$('.library-pagination').getBoundingClientRect();return pager.top-button.bottom});
  assert.ok(gap>=-1&&gap<=12,'Clear Filters and pagination have compact, nonoverlapping spacing: '+gap);
  await goPage2();assert.equal(await range.textContent(),'Showing 26–50 Of 63 Books');assert.equal(await rows().count(),25);
  await settle(page);
  const jump=await page.evaluate(platform=>{const results=$('#results').getBoundingClientRect(),header=document.querySelector('body > header').getBoundingClientRect(),shell=document.getElementById(platform+'-scroll-shell');return {resultsTop:results.top,contentTop:platform==='web'?header.bottom:shell.getBoundingClientRect().top,target:window.lastScrollTarget,focused:document.activeElement===$('.library-pagination')}},platform);
  assert.ok(jump.resultsTop>=jump.contentTop-1,platform+' page jump keeps results below the fixed header: '+JSON.stringify(jump));
  assert.equal(jump.target,'results');assert.ok(jump.focused,'Page navigation focuses the pagination controls');
  await page.locator('.library-page-books > .book').first().click();assert.equal(await page.evaluate(()=>window.edited),'own-26');
  await page.evaluate(platform=>{const scroller=platform==='web'?document.scrollingElement:document.getElementById(platform+'-scroll-shell');scroller.scrollTop+=600},platform);await settle(page);
  const sticky=await pager.evaluate((el,platform)=>{const header=document.querySelector('body > header').getBoundingClientRect(),shell=document.getElementById(platform+'-scroll-shell'),s=getComputedStyle(el),r=el.getBoundingClientRect();return {top:r.top,expected:platform==='web'?header.bottom:shell.getBoundingClientRect().top,position:s.position,background:s.backgroundColor,z:Number(s.zIndex),headerZ:Number(getComputedStyle(document.querySelector('body > header')).zIndex),overflow:document.documentElement.scrollWidth-innerWidth}},platform);
  assert.equal(sticky.position,'sticky');assert.ok(Math.abs(sticky.top-sticky.expected)<=2,platform+' pager remains beneath header: '+JSON.stringify(sticky));assert.ok(!['transparent','rgba(0, 0, 0, 0)'].includes(sticky.background));assert.ok(sticky.z<sticky.headerZ);assert.ok(sticky.overflow<=1);
  const scrollCalls=await page.evaluate(()=>window.scrollCalls);
  await page.evaluate(()=>{books[30]={...books[30],publisher:'Updated Publisher'};window.notifyCache()});
  assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 3');assert.equal(await page.evaluate(()=>window.scrollCalls),scrollCalls,'Background refresh does not scroll');

  const checkNumberLayout=async()=>{
   const layout=await pager.evaluate(el=>{const numbers=el.querySelector('.library-page-numbers'),current=numbers.querySelector('[aria-current="page"]'),other=[...numbers.querySelectorAll('button')].find(button=>button!==current),a=current&&getComputedStyle(current),b=other&&getComputedStyle(other),box=el.getBoundingClientRect(),buttons=[...el.querySelectorAll('button')].map(button=>button.getBoundingClientRect());return {overflow:document.documentElement.scrollWidth-innerWidth,internalOverflow:el.scrollWidth-el.clientWidth,within:buttons.every(r=>r.left>=box.left-1&&r.right<=box.right+1),currentCount:numbers.querySelectorAll('[aria-current="page"]').length,highlighted:!!a&&!!b&&(a.backgroundColor!==b.backgroundColor||a.color!==b.color||a.borderColor!==b.borderColor||a.fontWeight!==b.fontWeight)}});
   assert.ok(layout.overflow<=1&&layout.internalOverflow<=1&&layout.within,'Page controls fit the viewport: '+JSON.stringify(layout));
   assert.equal(layout.currentCount,1);assert.ok(layout.highlighted,'Current page has a distinct visible style');
  };
  for(const width of [375,320]){
   await page.setViewportSize({width,height:740});
   await page.evaluate(items=>{books=items;librarySource='own';libraryFilters={};library()},makeBooks(150));await settle(page);
   assert.deepEqual(await pager.locator('.library-page-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Previous','Page 1 Of 6','Page 2 Of 6','Page 3 Of 6','Page 4 Of 6','Page 5 Of 6','Page 6 Of 6','Next'],'All six numbered pages appear between accessible Previous and Next controls');
   await checkNumberLayout();
   const directions=await pager.locator('.library-page-direction').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width));assert.ok(Math.abs(directions[0]-directions[1])<=1,'Previous and Next equal widths: '+directions);
   await pager.getByRole('button',{name:'Page 4 Of 6',exact:true}).click();await settle(page);
   assert.equal(await pageNumber.getAttribute('aria-label'),'Page 4 Of 6');assert.equal(await range.textContent(),'Showing 76–100 Of 150 Books');assert.equal(await rows().count(),25);
   assert.equal(await rows().first().locator('strong').textContent(),'Book 076 Own','Numbered jump selects its page rather than moving one page');
   assert.ok(await pager.evaluate(el=>document.activeElement===el));await checkNumberLayout();
   await pager.getByRole('button',{name:'Page 6 Of 6',exact:true}).click();assert.ok(await next().isDisabled());assert.equal(await range.textContent(),'Showing 126–150 Of 150 Books');
   await pager.getByRole('button',{name:'Page 2 Of 6',exact:true}).focus();await page.keyboard.press('Enter');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 6','Numbered jumps support keyboard activation');

   await page.evaluate(items=>{books=items;libraryFilters={page:50};library()},makeBooks(2500));await settle(page);
   const links=await pager.locator('.library-page-numbers button').evaluateAll(buttons=>buttons.map(button=>Number(button.dataset.libraryPage)));
   assert.equal(links[0],1);assert.equal(links.at(-1),100);assert.ok([49,50,51].every(n=>links.includes(n)));assert.ok(links.length<=7,'Large totals keep a bounded page window');
   assert.equal((await pager.locator('.library-page-numbers').textContent()).match(/…/g)?.length,2,'Middle pages show ellipses for both omitted ranges');
   assert.equal(await pageNumber.getAttribute('aria-label'),'Page 50 Of 100');await checkNumberLayout();
   await pager.getByRole('button',{name:'Page 100 Of 100',exact:true}).click();assert.equal(await range.textContent(),'Showing 2476–2500 Of 2500 Books');assert.ok(await next().isDisabled());await checkNumberLayout();
   await pager.getByRole('button',{name:'Page 1 Of 100',exact:true}).click();assert.equal(await range.textContent(),'Showing 1–25 Of 2500 Books');assert.ok(await previous().isDisabled());await checkNumberLayout();
  }
  await page.setViewportSize({width:375,height:740});await page.evaluate(items=>{books=items;librarySource='own';libraryFilters={page:2};library()},ownBooks);await settle(page);
  if(native){console.log('PASS '+browser.browserType().name()+' '+platform+': compact sticky pager, six numbered pages, bounded ellipses, direct/keyboard jumps, 320/375px layouts, 25-book pages and no refresh scroll');return}

  await next().click();assert.equal(await rows().count(),13);assert.ok(await next().isDisabled());assert.equal(await range.textContent(),'Showing 51–63 Of 63 Books');
  await page.evaluate(()=>library());assert.equal(await pageNumber.getAttribute('aria-label'),'Page 3 Of 3','Ordinary view/save rerender preserves page');
  await page.evaluate(()=>{books=books.slice(0,40);window.notifyCache()});assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 2');assert.equal(await rows().count(),15);
  await page.evaluate(items=>{books=items;libraryFilters={};library()},ownBooks);
  await goPage2();await page.locator('#search').fill('Book 00');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 1');assert.equal(await rows().count(),9);
  await page.getByRole('button',{name:'Clear Filters',exact:true}).click();await goPage2();await page.locator('#sort').selectOption('author');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 3');
  await goPage2();await page.locator('#genre').selectOption('Fiction');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 3');
  await page.locator('#librarySource').selectOption('reader');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 2');
  assert.match(await firstShared().textContent(),/Shared By: Alice Reader/);assert.match(await firstShared().textContent(),/Library: Reader Library/);assert.doesNotMatch(await page.locator('#app').textContent(),/View Only/);
  await next().click();assert.equal(await rows().count(),24);assert.equal(await firstShared().locator('summary strong').textContent(),'Book 026 Shared');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).id),'shared-26','Second-page add action targets the visible book');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 2');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Request to Borrow',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).bookId),'loan-26','Second-page borrow action targets the visible copy');
  assert.equal(await page.evaluate(()=>window.cacheState.entries[0].rows[25].loanAvailability),'reserved','Adding display attribution preserves the cached copy’s optimistic loan state');
  assert.equal(await page.locator('#author').count(),0,'Author filter replaced by search');await page.locator('#search').fill('Author A');await page.locator('#search').press('Enter');await page.locator('#genre').selectOption('Fiction');await page.locator('#series').selectOption('Series One');await page.locator('#year').selectOption('2020');await next().click();
  assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 2');
  await page.evaluate(()=>{window.savedShared=window.cacheState.entries[0].rows;window.cacheState.entries[0].rows=null;window.notifyCache()});
  assert.equal(await rows().count(),0,'Pending authorization does not retain shared cards');assert.equal(await page.evaluate(()=>libraryFilters.page),2,'Temporary empty snapshot retains requested page');
   assert.equal(await page.locator('#results .empty').textContent(),'Loading Books…','Pending access must not falsely report no search results');
  for(const [id,value] of [['search','Author A'],['genre','Fiction'],['series','Series One'],['year','2020']])assert.equal(await page.locator('#'+id).inputValue(),value,'Pending snapshot retains '+id+' filter');
  await page.evaluate(()=>{window.cacheState.entries[0].rows=window.savedShared;window.notifyCache()});assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 2');assert.equal(await rows().count(),20);
  await page.locator('#librarySource').selectOption('all');assert.equal(await pageNumber.getAttribute('aria-label'),'Page 1 Of 5');await next().click();
  const visible=await firstShared().locator('summary strong').textContent();
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My Wishlist',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.calls.at(-1).title),visible,'Mixed own/shared page actions match its displayed subset');
  assert.equal(await pageNumber.getAttribute('aria-label'),'Page 2 Of 5');
  await firstShared().locator('summary').click();await page.evaluate(()=>window.deferAdd=true);
  const notices=await page.evaluate(()=>window.notifications.length);
  await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();await page.waitForFunction(()=>window.addPending);
  await next().click();const afterMove=await rows().first().textContent();
  await page.evaluate(()=>window.finishAdd());await page.waitForFunction(()=>!window.addPending);
  assert.equal(await pageNumber.getAttribute('aria-label'),'Page 3 Of 5');assert.equal(await rows().first().textContent(),afterMove);assert.equal(await page.evaluate(()=>window.notifications.length),notices,'Old-page completion cannot redraw or notify a new page');
  await firstShared().locator('summary').click();await firstShared().getByRole('button',{name:'Add to My TBR',exact:true}).click();await page.waitForFunction(()=>window.addPending);
  await page.evaluate(()=>{window.oldNext=document.querySelector('[data-library-page=next]');window.oldNumber=document.querySelector('[data-library-page="2"]');cloudUser={uid:'other'};auth.currentUser=cloudUser;librarySource='own';libraryFilters={};books=[];window.cacheState={connections:[],entries:[],ready:true,error:false};library();window.finishAdd();window.oldNext.click();window.oldNumber.click()});await page.waitForFunction(()=>!window.addPending);
  assert.equal(await page.locator('.library-pagination').count(),0,'Zero results hide pagination controls');assert.equal(await rows().count(),0);assert.equal(await page.locator('#results .empty').textContent(),'No Results Found!');assert.equal(await page.evaluate(()=>libraryFilters.page),1);
  assert.equal(await page.evaluate(()=>window.notifications.length),notices,'Old-account action cannot notify the new account');
  await page.evaluate(()=>{
   const book={title:'The Book',author:'A. Writer',isbn:'9780306406157',format:'Paperback'},connection=(id,libraryName,profile)=>({id,direction:'incoming',status:'accepted',libraryName,collections:['owned','wishlist'],profile}),entry=(id,sourceName,rows)=>({id,rows:rows.map(b=>({...b,sourceId:id,sourceName}))});
   books=[{...book,id:'desired',wishlist:true,owned:false}];librarySource='all';libraryFilters={mode:'wishlistMatches'};
   window.cacheState={ready:true,error:false,connections:[connection('alice','A & B Library',{firstName:'Alice',lastName:'Reader'}),connection('ben','Another Library',{firstName:'Ben',lastName:'Reader'}),connection('wish-only','Wish Only Library',{firstName:'Waiting',lastName:'Reader'})],entries:[
    entry('alice','A & B Library',[{...book,id:'copy-one',owned:true},{...book,id:'copy-two',owned:true}]),
    entry('ben','Another Library',[{...book,id:'title-match',isbn:'',owned:true}]),
    entry('wish-only','Wish Only Library',[{...book,id:'not-owned',owned:false,wishlist:true}]),
    entry('unconnected','Unconnected Library',[{...book,id:'unconnected-copy',owned:true,sourceOwnerName:'Unconnected Reader'}])
   ]};library();
  });
  assert.equal(await rows().count(),3,'Wishlist matches include owned copies, excluding wishlist-only and unconnected entries');
  await firstShared().locator('summary').click();
  assert.deepEqual(await firstShared().locator('.wishlist-match-sources li').allTextContents(),['Alice Reader · A & B Library','Ben Reader · Another Library'],'The information view lists each matching reader and library once');
  assert.match(await firstShared().textContent(),/Wishlist match · exact ISBN/);assert.doesNotMatch(await page.locator('#results').textContent(),/Waiting Reader|Unconnected Reader|View Only/);
   await page.evaluate(()=>{window.cacheState.connections=window.cacheState.connections.map(c=>c.id==='ben'?{...c,profile:null}:c);window.notifyCache()});
  assert.deepEqual(await firstShared().locator('.wishlist-match-sources li').allTextContents(),['Alice Reader · A & B Library','Name Not Available · Another Library']);assert.doesNotMatch(await page.locator('#results').textContent(),/Ben Reader/,'Missing current profile removes the former name');
  await page.evaluate(()=>{window.cacheState.connections=window.cacheState.connections.filter(c=>c.id!=='ben');window.notifyCache()});
  assert.equal(await rows().count(),2);assert.equal(await page.locator('.wishlist-match-sources').count(),0,'Revoked access removes the other owner even while an old entry remains in the fixture');
  assert.doesNotMatch(await page.locator('#results').textContent(),/Another Library|Ben Reader/);
  await page.evaluate(()=>{cloudUser={uid:'third-account'};auth.currentUser=cloudUser;books=[];librarySource='own';libraryFilters={};window.cacheState={connections:[],entries:[],ready:true,error:false};library()});
  assert.doesNotMatch(await page.locator('#app').textContent(),/Alice Reader|Ben Reader|A & B Library|Another Library/,'Account changes clear all former owner attribution');
  console.log('PASS '+browser.browserType().name()+' web: single and multiple wishlist owners, deduplicated owned-only matches, missing-profile fallback and revoked/account-change removal without View Only labels');
  console.log('PASS '+browser.browserType().name()+' web: page boundaries, filter/source/sort resets, pending-query restoration, refresh/shrink preservation, shared-action targeting, stale draw/account rejection including numbered buttons and one sticky top pager');
 }finally{await page.close()}
}
(async()=>{for(const [engine,platforms] of [[chromium,['web','android']],[webkit,['web','ios']]]){const browser=await engine.launch();try{for(const platform of platforms)await check(browser,platform)}finally{await browser.close()}}})().catch(error=>{console.error(error);process.exitCode=1});
