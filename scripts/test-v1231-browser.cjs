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
 assert.equal(await page.locator('.month-bars i').count(),12);
 assert.ok(await page.locator(".month-bars i").evaluateAll(bars=>bars.every(bar=>bar.offsetHeight===(bar.previousElementSibling.textContent==="0"?2:54))));
 assert.equal(await page.locator('.completed-date').count(),1);
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:750});
  assert.equal(await page.locator('.year-books hr').count(),0);
  for(const selector of ['#ownershipForm','#annualForm']){
   assert.ok(await page.locator(selector+' button').evaluate(button=>button.getBoundingClientRect().bottom<=button.closest('.goal-card').querySelector('.stat').getBoundingClientRect().top));
  }
  assert.ok(await page.locator('.goal-card>h3,.year-books>h3').evaluateAll(headers=>headers.length>=3&&headers.every(h=>getComputedStyle(h).borderRadius==='6px')));
  const layout=await page.evaluate(()=>['#year','#bookGoal','#annualForm button'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.y+b.height/2,b.right]}));
  assert.ok(layout.every(([y,r])=>Math.abs(y-layout[0][0])<3&&r<=width),JSON.stringify(layout))
 }
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 await click('Log Reading');await click('Yes');
 await page.locator('.daily-body input').fill('42');await click('Still Listening');
 assert.equal(await page.evaluate(()=>books[0].listeningPercent),42);
 assert.equal(await page.evaluate(()=>readingCalendar(books).size),1);
 await page.evaluate(()=>{document.querySelector('#app').replaceChildren();healthPanel()});
 assert.match(await page.locator('#healthTotals').innerText(),/2 books reviewed/);
 assert.equal(await page.locator('#healthScope,#healthCategory').count(),0);
 await page.check('#healthOnlyMissing');
 assert.ok(await page.isChecked('#healthOnlyMissing'));
 assert.deepEqual(errors,[]);
 console.log('PASS',engine.name(),'goals, audiobook log, all-record health, compact layout');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
