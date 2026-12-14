'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium,webkit}=require('playwright');
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  for(const version of [1,2]){
   const context=await browser.newContext();
   await context.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,''),contentType:'text/html'}):r.abort());
   // Keep a previous tab alive, exactly as a desktop session left open before the update.
   const prior=await context.newPage();await prior.goto('https://test.invalid/');
   await prior.evaluate(async version=>{
    await new Promise((ok,fail)=>{
     const request=indexedDB.open('thousandth-chapter',version);
     request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore('state');
      store.put({pending:[{id:'unsynced',title:'Draft',condition:'Used',...(version===1?{priority:'old'}:{})}]},'offline-v1:a');
     };
     request.onerror=()=>fail(request.error);
     request.onsuccess=()=>{window.previousDB=request.result;ok()};
    });
   },version);
   const page=await context.newPage();
   await page.goto('https://test.invalid/');
   await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
   await page.evaluate(()=>{
    const schedule=window.setTimeout;
    window.setTimeout=(callback,ms,...args)=>{
     if(ms===15000){window.stalled=callback;return 0}
     return schedule(callback,ms,...args);
    };
    window.startResult='pending';
    acknowledgeTestingNotice().then(async()=>{
     db=await openDB();
     const result=await deviceRecord('offline-v1:a');
     window.startResult=result.pending;
     db.close();
    }).catch(e=>window.startResult=e.message);
   });
   await page.getByRole('button',{name:'I understand'}).click();
   try{await page.waitForFunction(()=>window.startResult!=='pending',null,{timeout:3500})}
   catch{throw Error('Second tab stalled with database v'+version+' and button '+await page.locator('#testingNotice button').first().textContent())}
   assert.deepEqual(await page.evaluate(()=>window.startResult),[{id:'unsynced',title:'Draft'}]);
   assert.equal(await prior.evaluate(()=>window.previousDB.transaction('state').mode),'readonly');
   // The notice remains present in this fixture so simulate a delayed network sign-in.
   await page.evaluate(()=>window.stalled());
   assert.equal(await page.locator('#testingNotice [role=status]').isVisible(),true);
   assert.equal(await page.getByRole('button',{name:'Retry'}).isEnabled(),true);
   await context.close();
  }
  console.log('PASS',engine.name(),'opens v1 and v2 libraries while a previous tab remains active, preserves pending books');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
