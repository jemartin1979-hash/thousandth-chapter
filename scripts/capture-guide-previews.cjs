'use strict';
// Capture the application in a clean, offline browser using fictional records.
const {chromium}=require('playwright'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch();
 try{
 const page=await browser.newPage({viewport:{width:400,height:838},deviceScaleFactor:1.6,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 page.setDefaultTimeout(2500);
 page.on('pageerror',e=>console.log('UI error',e.message));
 page.on('dialog',e=>e.dismiss());
 await page.route('**/*',r=>r.request().url()==='https://test.invalid/'?r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}):r.abort());
 await page.route('**/great-vibes-latin-400-normal.woff2',r=>r.fulfill({path:'node_modules/@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2',contentType:'font/woff2'}));
 await page.goto('https://test.invalid/');
 for(const path of ['style.css','v122-intelligence.css'])await page.addStyleTag({path});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(()=>{
  document.getElementById('testingNotice').remove();
  cloudUser={uid:'fixture'};auth={currentUser:cloudUser};cloudReady=true;
  webSubscriptionAccess={owner:'fixture',plan:'annual',paidThroughMs:null,checkedAt:Date.now()};
  settings={...defaults(),theme:'Garden',libraryName:"The Garden Library",userProfile:{firstName:'Demo',lastName:'Reader'},ownershipGoal:50,
   showReadingStreak:false,homeTiles:['physical','ebook','audio'],bookSliderDisplay:'title',goals:{[yearNow]:12},
   homeRows:[{kind:'reading',source:'own'},{kind:'recent',source:'own'}]};
  const make=(id,title,author,format,extra)=>({id,title,author,format,added:today(),status:'Reading',owned:true,readings:[],demo:true,...extra});
  books=[make('a','A Quiet Harbor','Nora Vale','Audiobook',{durationMinutes:244,price:'12.50',narrator:'Lena Rivers',listeningPercent:50,
    readings:[{id:'log',started:today(),daily:{[today()]:{audio:true,progress:'50',state:'Reading'}}}]}),
   make('b','Garden of Glass','Emil Shaw','Paperback',{pages:320,currentPage:96}),
   make('c','The Last Map','June Lake','eBook',{pages:280,currentPage:210}),
   make('d','Winter Letters','Sage Hill','Audiobook',{durationMinutes:415,listeningPercent:40,narrator:'River Cole',owned:false,borrowed:true,borrowedSource:'City Library',price:15,retailValue:23,replacementValue:28,condition:'Good',shelf:'Study',signed:true,arc:true}),
   make('e','After the Tide','Nora Vale','Paperback',{status:'Finished',pages:312,readings:[{started:priorReadingDay(today()),finished:today()}]}),
   make('f','April Skies','Emil Shaw','Audiobook',{status:'Finished',durationMinutes:402,readings:[{started:priorReadingDay(today()),finished:today()}]})];
  commit=async()=>true;connectionCall=async()=>({connections:[]});
  initializePinnedHeader();render();
 });
 fs.mkdirSync('screens',{recursive:true});
 async function shot(name,selector,align='center'){
  try{
   if(selector)await page.locator(selector).first().evaluate((e,block)=>e.scrollIntoView({block,behavior:'instant'}),align);
   await page.waitForTimeout(280);
   const image=await page.screenshot({type:'jpeg',quality:94,path:'screens/'+name+'.jpg',animations:'disabled'});
   console.log('Captured',name,image.length);
  }catch(e){console.error(name,e.message)}
 }
 const step=async(name,action)=>{try{await action()}catch(e){console.error(name,e.message)}};
 const close=async()=>page.evaluate(()=>{if(modal.open)closeModal();window.scrollTo(0,0)});
 const edit=async id=>{await close();await page.evaluate(id=>editBook(id,{},true),id)};
 const details=async id=>{await close();await page.evaluate(id=>viewBook(id),id)};
 await shot('home');
 await step('library',async()=>{
  await page.evaluate(()=>{listMode='all';libraryFilters={mode:'all'};tab='library';render()});
  await shot('library','[data-book="a"]','center');
 });
 await step('editor',async()=>{
  await edit('a');await shot('editor','[data-time=duration]');
  await shot('price','[name=price]');
  await page.locator('[name=durationMins]').fill('244');
  await shot('minutes','[data-time=duration]');
  await page.locator('[name=durationMins]').blur();
  await page.locator('[name=format]').selectOption({label:'Paperback'});await page.locator('[name=pages]').fill('320');await page.locator('[name=currentPage]').fill('96');await shot('print','[name=format]','center');
  await page.locator('[name=format]').selectOption({label:'eBook'});await page.locator('[name=pages]').fill('280');await page.locator('[name=currentPage]').fill('210');await shot('ebook','[name=format]','center');
  await edit('b');await shot('valuation','[name=marketValue]');
  await edit('d');await shot('borrow-audio','[data-time=duration]');await shot('borrow-edit','[name=borrowedSource]');
 });
 await step('details',async()=>{
  await details('a');await shot('book');await shot('details','.book-detail-list');
  await details('d');await shot('borrow','.book-detail-list');
 });
 await step('log',async()=>{
  await close();await page.evaluate(()=>{tab='goals';goals();document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));openReading(today(),true)});
  const log=page.locator('dialog[open] .daily-body');
  await log.getByRole('button',{name:'Yes',exact:true}).click();
  await shot('log');
  await log.locator('[name=listeningPercent]').fill('25');await shot('quarter');
  await log.locator('[name=listeningMins]').fill('122');await shot('raw');
  await log.locator('[name=listeningMins]').blur();await shot('half');
  
  await page.locator('dialog[open] [data-cancel]').click();
  await page.evaluate(()=>{const el=document.querySelector('.reading-panel details');if(el)el.open=true});
  await shot('history','.reading-panel');await shot('year','.year-books','center');
  await page.evaluate(()=>{delete books[0].durationMinutes;openReading(today(),true)});
  await log.getByRole('button',{name:'Yes',exact:true}).click();await shot('unknown');
  await page.locator('dialog[open] [data-cancel]').click();
 });
 await step('contributor',async()=>{
  await close();await page.evaluate(()=>{books[0].durationMinutes=244;openContributorEditor({...books[0],sharedBookId:'a',sourceId:'set',sharedRevision:'one'},'fixture')});
  await shot('contributor','[data-contributor-form] [name=narrator]');
  await close();await page.evaluate(()=>{const root=document.getElementById('app');root.innerHTML=connectedBookRow({...books[0],sourceName:'Friends',sourceOwnerName:'Demo Reader',sourceId:'set'});root.querySelector('details').open=true});
  await shot('shared');
 });
 await step('audit',async()=>{
  await close();await page.evaluate(()=>{document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab==='more'));document.getElementById('app').replaceChildren();healthPanel()});
  await shot('health','.audit-group:has-text("Digital & Audiobook Details")');
 });
 await step('preferences',async()=>{
  await page.evaluate(()=>{document.getElementById('app').replaceChildren();profileAppearancePanel()});
  await page.locator('[data-rows]').click();await shot('preferences');
 });
 await step('insights',async()=>{
  await page.locator('dialog[open] [data-cancel], dialog[open] button:has-text("Cancel")').first().click();
  await page.addScriptTag({path:'v122-intelligence.js'});
  await page.evaluate(()=>{
   window.baseLibrary=books;const authors=['Nora Vale','Emil Shaw','June Lake','Sage Hill','Iris Reed','Nick Bell','Wren Hart','Cora Day','Lane West','Anne Park','Mina Hale','Kit Finch'];
   books=authors.map((author,i)=>({id:'title'+i,title:'Book '+(i+1),author,format:'Paperback',owned:true,demo:true,
    genre:['Mystery','Fiction','Historical Fiction','Romance'][i%4],genreManual:true,
    added:today(),readings:i<2?[{finished:today()}]:[]}));
   tab='more';moreTab='health';
   document.getElementById('app').innerHTML='<h2>Manage</h2>';
   TTCCollectionIntelligence.panel();organizeMore();
  });
  await page.locator('[data-v122-picker]').selectOption('overview');
  await page.evaluate(()=>{
   const top=document.querySelector('body > header').offsetHeight+document.querySelector('.more-rail').offsetHeight;
   window.scrollBy(0,document.querySelector('.rank-heading').getBoundingClientRect().top-top-9);
  });
  await shot('insights');await page.evaluate(()=>{books=baseLibrary});
 });

 const reset=async()=>page.evaluate(()=>{
  for(const d of document.querySelectorAll('dialog[open]')){if(d===modal)closeModal();else d.close()}
  window.scrollTo(0,0);
 });
 const show=async(t)=>{await reset();await page.evaluate(t=>{tab=t;render()},t)};
 const manage=async(section)=>{
  await reset();await page.evaluate(section=>{
   cloudUser.email='reader@example.com';cloudUser.emailVerified=true;
   tab='more';moreTab=section;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
   for(const b of books){b.genre=b.id==='a'?'Fiction':b.id==='b'?'Fantasy':'Mystery';b.genreManual=true}
   connectionCall=async({action})=>({connections:action==='list'?[{id:'a'.repeat(64),recipientEmail:'reader@example.com',status:'accepted',direction:'outgoing',role:'viewer',collections:['owned']}]:[]});
   more();
   if(section==='profile')profileAppearancePanel();
   if(section==='health'){
    if(!books.some(b=>b.id==='second'))books.push({...books[1],id:'second'});
    healthPanel();TTCCollectionIntelligence.panel()
   }
   if(section==='sharing')connectedLibrariesPanel();
   if(section==='account'){
    sdk={};cloudUser.providerData=[{providerId:'password'}];
    watchPushPreferences=()=>{};pushPreferences={ready:true,uid:cloudUser.uid,values:{}};
    status('Cloud synced');updatePanel();pushPanel();cloudPanel();
   }
   if(section==='feedback')feedbackPanel();
   if(section==='about')aboutPanel();
   if(section==='backup')importPanel();
   organizeMore();
  },section);
 };
 await step('add',async()=>{
  await show('add');await shot('add');await page.locator('#query').fill('A Quiet Harbor');await shot('lookup');
 });
 await step('quick',async()=>{
  await show('library');
  const cover=await page.locator('[data-book="b"] .cover').first().screenshot({type:'jpeg'});
  await show('add');
  await page.evaluate(cover=>{rapidActive=true;quickReview({...books[1],cover:'data:image/jpeg;base64,'+cover})},cover.toString('base64'));await shot('quick');await page.evaluate(()=>{rapidActive=false});
 });
 await step('streak',async()=>{
  await page.evaluate(()=>{settings.showReadingStreak=true});await show('home');await shot('streak');
  const b=await page.locator('[data-home-tile="physical"]').boundingBox();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.waitForTimeout(750);
  await page.mouse.move(205,315,{steps:6});await shot('move');await page.mouse.up();
 });
 await step('thoughts',async()=>{
  await page.evaluate(()=>{books[0].notes='The harbor felt like a character in its own right. I loved how the sound of the bell changed meaning in the last chapter.';books[0].rating=4;books[0].status='Finished'});
  await show('library');await shot('notes','[data-book="a"]');
  await page.locator('[data-book="a"] .thought-bubble').first().click();await shot('thoughts');
 });
 for(const key of ['shelves','collections','series'])await step(key,async()=>{
  await show('library');await page.evaluate(k=>openOrganization(k),key);await shot(key);
 });
 for(const key of ['profile','statistics','feedback','about','backup','insurance','account','sharing','health']){
  await step(key,async()=>{
   await manage(key);await shot('manage-'+key);
   if(key==='profile'){await shot('theme','[data-theme]');await shot('customize','[data-rows]','end')}
   if(key==='sharing'){await page.getByRole('button',{name:'Contribute',exact:true}).first().click();await shot('permissions')}
   if(key==='health'){for(const k of ['duplicates','valuation']){await page.locator('[data-v122-picker]').selectOption(k);await shot('section-'+k)}}
   if(key==='backup'){await page.evaluate(()=>{goodreadsPanel()});await shot('goodreads')}
  })
 }
 await step('physical',async()=>{await show('library');await edit('b');await shot('cover-edit');await shot('signed','[name=signed]');await shot('journal','text=Reading Journal')});
 await step('collections-menu',async()=>{await show('library');await edit('b');await page.locator('#bookCollectionsSummary').click();await shot('lists')});
 await step('library-tools',async()=>{await show('library');await shot('library-tools');await page.evaluate(()=>{connectionCall=async()=>({loans:[],next:''});openLending()});await shot('loans')});
 await step('invite',async()=>{await manage('sharing');await page.locator('#connectInvite').click();await shot('invite')});
 await step('alerts',async()=>{await manage('account');await shot('sync');await shot('notifications','#pushCategories','center')});
 await step('cover',async()=>{await show('library');await edit('b');await page.locator('#setCoverPhoto').click();await shot('cover-source')});
 await step('sliders',async()=>{await manage('profile');await shot('slider-display','[data-rows]','center');await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));await shot('choices')});
 await step('review',async()=>{await show('goals');await page.evaluate(()=>{books[0].status='Reading';openReading(today(),true)});const log=page.locator('dialog[open] .daily-body');await log.getByRole('button',{name:'Yes',exact:true}).click();await log.getByRole('button',{name:'Finished',exact:true}).click();await shot('finish')});
 await step('valuation-edit',async()=>{await show('library');await edit('b');await shot('physical-value','[name=marketValue]')});
 await step('login',async()=>{await reset();await page.evaluate(()=>{readRegistration=async()=>'approval';loginScreen()});await shot('welcome')});
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
