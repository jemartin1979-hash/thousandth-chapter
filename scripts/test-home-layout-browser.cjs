const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
 const page=await browser.newPage({viewport:{width:360,height:800}});
 page.setDefaultTimeout(4000);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('https://test.invalid/',r=>r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}));
 await page.goto('https://test.invalid/');await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(()=>{
  document.getElementById('testingNotice').remove();
  cloudUser={uid:'test'};auth={currentUser:cloudUser};cloudReady=true;webSubscriptionAccess={owner:'test',plan:'annual',paidThroughMs:null};
  settings=defaults();settings.goals={[yearNow]:20};
  books=[{id:'a',title:'Sample',author:'Test',format:'Audiobook',status:'Reading',readings:[],owned:true},{id:'b',title:'Other',author:'Test',format:'Paperback',status:'Finished',wishlist:true,readings:[{started:today(),finished:today()}]}];
  commit=async()=>true;render=()=>goals();goals();
 });
 await page.evaluate(()=>{
  settings={...defaults(),theme:'Lavender',homeTiles:['physical','tbr','wishlist'],showReadingStreak:true,homeRows:[{kind:'reading',source:'own'},{kind:'recent',source:'own'}],goals:{[yearNow]:40},ownershipGoal:1000};
  applyTheme(settings,false);books[0].listeningPercent=52;
  books[1].added=today();home();
 });
 const dash=page.locator('.classic-dashboard'),first=page.locator('[data-summary=physical]'),second=page.locator('[data-summary=reading]');
 assert.equal(await dash.locator('.half-goal').count(),0);
 assert.equal(await dash.locator('.home-streak').count(),1);
 assert.ok(await dash.locator('.home-book-progress').count()>=1);
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:950});
  for(const [a,b] of [[50,100],[100,50],[100,100],[50,50]]){
   await page.evaluate(([a,b])=>{settings.physicalGoalWidth=a;settings.readingGoalWidth=b;home()},[a,b]);
   const x=await first.boundingBox(),y=await second.boundingBox(),z=await dash.boundingBox();
   assert.ok(Math.abs(x.width-(a===50&&b===50?(z.width-8)/2:z.width))<2&&Math.abs(y.width-(b===50&&a===50?(z.width-8)/2:z.width))<2,JSON.stringify({x,y,z}));
   assert.equal(Math.abs(x.y-y.y)<2,a===50&&b===50);
   assert.equal(await second.locator('.goal-pace').count(),a===50&&b===50?0:1);
   assert.ok(await dash.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   assert.ok(await dash.locator('.dash-panel').evaluateAll(nodes=>nodes.length>=4&&nodes.every(el=>{
    const css=getComputedStyle(el);return css.borderTopStyle==='solid'&&css.borderTopWidth==='1px';
   })));
  }
 }
 await page.setViewportSize({width:375,height:1020});

 const dragHome=async(from,to,hold)=>{
  const x=await page.locator(from).boundingBox();await page.mouse.move(x.x+x.width/2,x.y+18);await page.mouse.down();
  if(hold)await page.locator(from+'.order-held').waitFor();
  const y=await page.locator(to).boundingBox();await page.mouse.move(y.x+y.width/2,y.y+20,{steps:6});await page.mouse.up();
 };
 assert.equal(await dash.locator(':scope > [data-home-tile]').count(),3);
 assert.equal(await dash.locator('[data-home-grid]').count(),0);
 const tileOrder=()=>dash.locator('[data-home-tile]').evaluateAll(els=>els.map(el=>el.dataset.homeTile));
 await dragHome('[data-home-tile=physical]','[data-home-tile=wishlist]',true);
 assert.deepEqual(await tileOrder(),['tbr','wishlist','physical']);
 await dash.locator('[data-cancel]').click();
 assert.deepEqual(await tileOrder(),['physical','tbr','wishlist']);
 await dragHome('[data-home-row="0"]','[data-home-row="1"]',true);
 await dragHome('[data-home-tile=physical]','[data-home-tile=tbr]',false);
 assert.deepEqual(await tileOrder(),['physical','tbr','wishlist'],'a new drag requires a new hold even in edit mode');
 await dragHome('[data-home-tile=physical]','[data-home-tile=tbr]',true);
 await dash.locator('[data-save]').click();
 assert.deepEqual(await page.evaluate(()=>settings.homeRows.map(r=>r.kind)),['recent','reading','recommended']);
 assert.deepEqual(await tileOrder(),['tbr','physical','wishlist']);
 // Both filled and missed Home days must survive book selection. Save a
 // different past day using the calendar without recording anything for today.
 const days=dash.locator('[data-reading-day]');
 assert.equal(await days.count(),7);
 const dates=await days.evaluateAll(nodes=>nodes.map(n=>n.dataset.readingDay));
 const log=page.locator('dialog[open] .daily-body');
 const answer=name=>log.getByRole('button',{name,exact:true}).click();
 const cancel=async()=>{await page.locator('dialog[open] [data-cancel]').click();await log.waitFor({state:'detached'})};
 const prompt=async()=>{
  assert.equal(await log.locator('h3').textContent(),'Did you read this book?');
  assert.equal(await log.locator('.daily-current strong').textContent(),'Sample');
  assert.equal(await log.locator('input[type=search]').count(),0);
  return log.innerHTML();
 };
 await page.evaluate(()=>{settings.readingAnswers={[priorReadingDay(today())]:'later'};checkReading()});
 const standard=await prompt();await answer('Yes');
 assert.equal(await log.locator('input[type=date]').inputValue(),dates[5]);
 await cancel();
 await dash.locator('.home-streak .row button').click();
 assert.equal(await prompt(),standard);await cancel();
 for(const index of [0,1,2,3,5,6,4]){
  await days.nth(index).click();
  assert.equal(await prompt(),standard);
  if(index===4){
   await answer('No');
   assert.equal(await log.locator('.daily-results button').count(),0);
   await log.locator('input[type=search]').fill('Sample');await log.locator('.daily-results button').click();
  }else await answer('Yes');
  assert.deepEqual(await log.locator('.daily-actions button').allTextContents(),['Still Reading','Finished','Did Not Finish']);
  const date=log.locator('input[type=date]');
  assert.equal(await date.inputValue(),dates[index]);
  assert.equal(await date.getAttribute('max'),dates[6]);
  if(index!==4){await cancel();continue}
  await date.fill(dates[3]);await log.locator('[name=listeningPercent]').fill('17');
  await log.getByRole('button',{name:'Still Reading',exact:true}).click();
  await log.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>Object.keys(books[0].readings[0].daily)),[dates[3]]);
  assert.equal(await page.evaluate(()=>settings.readingAnswers[today()]),undefined);
 }
 // Another current book has a newer entry. The full popup still applies.
 await page.evaluate(()=>{
  books.push({id:'c',title:'Paper',author:'Author',format:'Paperback',owned:true,status:'Reading',currentPage:81,readings:[{started:today()}]});
  home();
 });
 await days.nth(2).click();
 const current=log.getByLabel('Currently reading');
 assert.deepEqual(await current.locator('option').allTextContents(),['Sample','Paper']);
 await current.selectOption({label:'Paper'});await answer('Yes');
 assert.equal(await log.locator('input[type=date]').inputValue(),dates[2]);
 assert.deepEqual(await log.locator('.daily-actions button').allTextContents(),['Still Reading','Finished','Did Not Finish']);
 await log.locator('input[type=number]').fill('40');await answer('Finished');
 await log.locator('textarea').fill('Earlier read');await log.locator('[data-rating-star="3"]').click();
 await page.locator('dialog[open]').getByRole('button',{name:'Save',exact:true}).click();await log.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>[books[2].notes,books[2].rating,books[2].status,books[2].currentPage,books[2].readings[0].finished,books[2].readings[1].started]),['Earlier read',3,'Reading',81,dates[2],dates[6]]);
 // Profile is staged. Disabling the log also suppresses direct and deferred
 // entry points. The independent show-on-Home preference survives re-enabling.
 const openPrefs=()=>page.evaluate(()=>{document.querySelector('#app').replaceChildren();profileAppearancePanel()});
 await page.evaluate(()=>{
  window.originalSave=cloudSave;window.originalConnection=connectionCall;
  connectionCall=async()=>({connections:[]});cloudSave=async()=>{window.savedPrefs=clone(settings)};
  settings.userProfile={firstName:'Test',lastName:'Reader',photo:''};
  settings.readingAnswers={[priorReadingDay(today())]:'later'};
  window.allHistory=JSON.stringify(books);
 });
 await openPrefs();
 const pref=page.locator('[data-profile-editor]'),toggle=pref.getByRole('checkbox',{name:'Track Reading Log',exact:true}),streak=pref.locator('[data-streak]');
 const savePrefs=async()=>{await pref.locator('[data-save]').click();await page.waitForFunction(()=>document.querySelector('[data-profile-editor] [data-save]').disabled && !document.querySelector('[data-save-status]'))};
 assert.ok(await toggle.isChecked()&&await streak.isChecked());
 await toggle.uncheck();assert.ok(await streak.isDisabled());
 assert.equal(await page.evaluate(()=>settings.trackReadingLog),undefined);
 await savePrefs();await page.evaluate(()=>{settings=clone(savedPrefs);home()});
 assert.equal(await dash.locator('.home-streak').count(),0);
 assert.equal(await dash.locator('[data-summary=reading]').count(),1);
 await page.evaluate(()=>{goals();promptedReading='';checkReading();void openReading(today(),true)});
 assert.equal(await page.locator('.reading-panel,.daily-body').count(),0);
 assert.ok(await page.evaluate(()=>JSON.stringify(books)===allHistory&&settings.showReadingStreak));
 await openPrefs();assert.ok(!await toggle.isChecked()&&await streak.isDisabled());
 await toggle.check();assert.ok(await streak.isChecked());await savePrefs();
 await page.evaluate(()=>{cloudSave=originalSave;connectionCall=originalConnection;settings=clone(savedPrefs);home()});
 assert.equal(await days.count(),7);
 await page.evaluate(()=>{books.forEach(b=>b.status='Finished');home()});
 await days.nth(0).click();
 assert.match(await log.locator('h3').textContent(),/^Did you read on /);
 await answer('Yes');await log.locator('input[type=search]').fill('Paper');await log.locator('.daily-results button').click();
 assert.equal(await log.locator('input[type=date]').inputValue(),dates[0]);
 await cancel();
 console.log('PASS',engine.name(),'seven streak dates, reminder parity, multiple current books, search, finish, profile opt-out and restore');
 await page.evaluate(()=>{settings.showReadingStreak=false;home()});
 assert.equal(await dash.locator('.home-streak').count(),0);
 await page.evaluate(()=>{tab='more';moreTab='backup';more();importPanel();bulkPanel();organizeMore()});
 assert.deepEqual(await page.locator('#app > [data-more-section="backup"] h3').allTextContents(),['Back Up Your Library','Import','Demo Library & Protected Reset']);
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:780});
  const reset=page.locator('.reset-actions button');
  assert.deepEqual(await reset.allTextContents(),['Delete Library','Remove Sample Books']);
  assert.ok(await reset.evaluateAll(([a,b])=>a.offsetTop===b.offsetTop&&a.offsetHeight===b.offsetHeight&&Math.abs(a.offsetWidth-b.offsetWidth)<=1&&[a,b].every(x=>x.scrollWidth<=x.clientWidth+1)));
  const buttons=await page.locator('.backup-actions').evaluate(row=>{
   const [a,b]=[...row.children],x=a.getBoundingClientRect(),y=b.getBoundingClientRect(),z=row.getBoundingClientRect();
   return [Math.abs(x.width-y.width)<1,x.height===y.height&&x.height>0,Math.abs(x.left-z.left-(z.right-y.right))<1,y.left-x.right>=7,[a,b].every(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1)];
  });
  assert.ok(buttons.every(Boolean),JSON.stringify(buttons));
 }
 assert.equal(await page.locator('[data-more="statistics"]').count(),0);
 await page.locator('[data-more="insurance"]').evaluate(el=>el.click());
 assert.deepEqual(await page.locator('#app > [data-more-section="insurance"]:visible > h3').allTextContents(),['Library Valuation','Insurance Center']);
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{
  tab='add';window.simulatedCode='';window.signals=[];window.releaseCount=0;
  const feedback=scanFeedback;scanFeedback=ok=>{signals.push(ok);feedback(ok)};
  sharedLookupCandidates=ttcCatalogLookup=async()=>[];
  fetchSearchBatch=async s=>{s.sources.forEach(p=>p.done=true);s.results=[{title:'Pride and Prejudice',author:'Jane Austen',format:'Paperback',isbn:s.isbn,cover:'icon-192.png'}]};
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getVideoTracks:()=>[{readyState:'live'}],getTracks:()=>[{stop(){releaseCount++}}]})}});
  Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{configurable:true,set(){}});
  HTMLMediaElement.prototype.play=async()=>{};
  window.BarcodeDetector=class {async detect(){return simulatedCode?[{rawValue:simulatedCode}]:[]}};
  add();
 });
 const scan=page.locator('.isbn-query-wrap .ttc-isbn-scan');
 assert.equal(await page.locator('#bulk,[data-free-camera]').count(),0);
 assert.ok(await page.evaluate(()=>{
  const button=document.querySelector('.lookup-submit button').getBoundingClientRect();
  const counts=document.querySelector('#rapidPanel').getBoundingClientRect();
  return button.bottom<=counts.top&&Math.abs(button.left+button.right-counts.left-counts.right)<2;
 }));
 const camera=page.locator('#singleBookScan video');
 const toggleScanner=page.locator('#rapidToggle');
 assert.equal(await camera.count(),0);
 assert.equal(await toggleScanner.textContent(),'Open Scanner');
 await toggleScanner.click();
 await camera.waitFor();
 assert.equal(await page.locator('#app #cloudStatus').count(),0);
 for(const [width,height] of [[320,568],[390,844],[768,1024]]){
  await page.setViewportSize({width,height});
  await page.waitForFunction(()=>{const main=document.querySelector('#app'),el=document.querySelector('#singleBookScan video'),nav=document.querySelector('#nav');
   const v=el.getBoundingClientRect(),bottom=nav.getBoundingClientRect().top||innerHeight;
   return v.height>60&&v.bottom<=bottom+1&&main.scrollHeight<=main.clientHeight+1&&main.scrollWidth<=main.clientWidth+1;
  },null,{timeout:3200});
 }
 const guide=page.locator('#singleBookScan .scan-guide');
 assert.equal(await guide.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
 assert.notEqual(await guide.locator('i').evaluate(el=>getComputedStyle(el).boxShadow),'none');
 await page.evaluate(()=>window.simulatedCode='9780141439519');
 await page.locator('#singleBookScan .scan-invalid').waitFor();
 assert.equal(await guide.evaluate(el=>getComputedStyle(el).color),'rgb(255, 53, 53)');
 await page.waitForTimeout(450);
 assert.deepEqual(await page.evaluate(()=>signals),[false]);
 await page.evaluate(()=>window.simulatedCode='9780141439518');
 await page.locator('#singleBookScan .scan-success').waitFor();
 assert.equal(await guide.evaluate(el=>getComputedStyle(el).color),'rgb(53, 250, 124)');
 await page.locator('#quickFinish').waitFor();
 assert.deepEqual(await page.evaluate(()=>signals),[false,true]);
 assert.equal(await page.evaluate(()=>releaseCount),1);
 await page.evaluate(()=>window.simulatedCode='');
 await page.locator('#quickSkip').click();
 await page.evaluate(()=>{endRapid();add()});
 await toggleScanner.click();await camera.waitFor();
 assert.equal(await toggleScanner.textContent(),'Close Scanner');await toggleScanner.click();
 assert.equal(await camera.count(),0);
 await page.setViewportSize({width:390,height:800});
 await scan.click();
 await page.waitForSelector('#camera');
 await page.evaluate(()=>window.simulatedCode='9780141439518');
 await page.locator('dialog[open] #quickFinish').waitFor();
 await page.locator('#quickOwned').check();
 await page.evaluate(()=>window.simulatedCode='');
 await page.locator('#quickSave').click();
 await page.waitForSelector('#camera');
 await page.evaluate(()=>window.simulatedCode='9780141439518');
 await page.locator('dialog[open] #quickFinish').waitFor();
 await page.evaluate(()=>window.simulatedCode='');
 await page.locator('#quickSkip').click();
 await page.waitForSelector('#camera');await page.evaluate(()=>window.simulatedCode='9780061120084');
 await page.locator('dialog[open] #quickFinish').waitFor();
 await page.locator('#quickOwned').check();await page.locator('#quickFinish').click();
 assert.equal(await page.innerText('#rapidProgress'),'2 Added · 1 Duplicate · 0 Unmatched');
 assert.ok(await page.evaluate(()=>!rapidActive&&!modal.open));
 assert.deepEqual(errors,[]);console.log('PASS scanner');

 console.log('PASS',engine.name(),'goal widths, streak visibility, tile and carousel drag, cancel, save and backup layout');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
