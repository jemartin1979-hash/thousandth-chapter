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
   assert.ok(await dash.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  }
 }
 await page.setViewportSize({width:375,height:1020});

 const dragHome=async(from,to,hold)=>{
  const x=await page.locator(from).boundingBox();await page.mouse.move(x.x+x.width/2,x.y+18);await page.mouse.down();
  if(hold)await page.locator('.home-order-bar').waitFor();
  const y=await page.locator(to).boundingBox();await page.mouse.move(y.x+y.width/2,y.y+20,{steps:6});await page.mouse.up();
 };
 const tileOrder=()=>dash.locator('[data-home-tile]').evaluateAll(els=>els.map(el=>el.dataset.homeTile));
 await dragHome('[data-home-tile=physical]','[data-home-tile=wishlist]',true);
 assert.deepEqual(await tileOrder(),['tbr','wishlist','physical']);
 await dash.locator('[data-cancel]').click();
 assert.deepEqual(await tileOrder(),['physical','tbr','wishlist']);
 await dragHome('[data-home-row="0"]','[data-home-row="1"]',true);
 await dragHome('[data-home-tile=physical]','[data-home-tile=tbr]',false);
 await dash.locator('[data-save]').click();
 assert.deepEqual(await page.evaluate(()=>settings.homeRows.map(r=>r.kind)),['recent','reading']);
 assert.deepEqual(await tileOrder(),['tbr','physical','wishlist']);
 await page.evaluate(()=>{settings.showReadingStreak=false;home()});
 assert.equal(await dash.locator('.home-streak').count(),0);
 await page.evaluate(()=>{tab='more';moreTab='backup';more();importPanel();bulkPanel();organizeMore()});
 assert.deepEqual(await page.locator('#app > [data-more-section="backup"] h3').allTextContents(),['Back Up Your Library','Import','Demo Library & Protected Reset']);
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:780});
  const buttons=await page.locator('.backup-actions').evaluate(row=>{
   const [a,b]=[...row.children],x=a.getBoundingClientRect(),y=b.getBoundingClientRect(),z=row.getBoundingClientRect();
   return [Math.abs(x.width-y.width)<1,x.height===y.height&&x.height>0,Math.abs(x.left-z.left-(z.right-y.right))<1,y.left-x.right>=7,[a,b].every(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1)];
  });
  assert.ok(buttons.every(Boolean),JSON.stringify(buttons));
 }
 await page.locator('[data-more="statistics"]').evaluate(el=>el.click());
 assert.deepEqual(await page.locator('#app > [data-more-section="statistics"]:visible > h3').allTextContents(),['Collection Statistics','Genre Breakdown','Library Valuation']);
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{
  tab='add';add();window.simulatedCode='';
  sharedLookupCandidates=ttcCatalogLookup=async()=>[];
  fetchSearchBatch=async s=>{s.sources.forEach(p=>p.done=true);s.results=[{title:'Pride and Prejudice',author:'Jane Austen',format:'Paperback',isbn:s.isbn,cover:'icon-192.png'}]};
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getVideoTracks:()=>[{readyState:'live'}],getTracks:()=>[]})}});
  Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{configurable:true,set(){}});
  HTMLMediaElement.prototype.play=async()=>{};
  window.BarcodeDetector=class {async detect(){return simulatedCode?[{rawValue:simulatedCode}]:[]}};
 });
 const scan=page.locator('.isbn-query-wrap .ttc-isbn-scan');
 assert.equal(await page.locator('#bulk,[data-free-camera]').count(),0);
 assert.ok(await page.evaluate(()=>{
  const button=document.querySelector('.lookup-submit button').getBoundingClientRect();
  const counts=document.querySelector('#rapidProgress').getBoundingClientRect();
  return button.bottom<=counts.top&&Math.abs(button.left+button.right-counts.left-counts.right)<2;
 }));
 await scan.click();
 await page.waitForSelector('#camera');
 await page.evaluate(()=>window.simulatedCode='9780141439518');
 await page.locator('#lookupResults button.book').click();
 await page.locator('#quickOwned').check();
 await page.evaluate(()=>window.simulatedCode='');
 await page.locator('#quickSave').click();
 await page.waitForSelector('#camera');
 await page.evaluate(()=>window.simulatedCode='9780141439518');
 await page.locator('#lookupResults button.book').click();
 await page.evaluate(()=>window.simulatedCode='');
 await page.locator('#quickSkip').click();
 await page.waitForSelector('#camera');await page.evaluate(()=>window.simulatedCode='9780061120084');
 await page.locator('#lookupResults button.book').click();
 await page.locator('#quickOwned').check();await page.locator('#quickFinish').click();
 assert.equal(await page.innerText('#rapidProgress'),'2 Added · 1 Duplicate · 0 Unmatched');
 assert.ok(await page.evaluate(()=>!rapidActive&&!modal.open));
 assert.deepEqual(errors,[]);console.log('PASS scanner');

 console.log('PASS',engine.name(),'goal widths, streak visibility, tile and carousel drag, cancel, save and backup layout');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
