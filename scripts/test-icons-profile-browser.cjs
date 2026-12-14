'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium,webkit}=require('playwright');
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
 for(const [width,platform,plan] of [[320,'web','annual'],[390,'android','annual'],[375,'ios','free'],[768,'ios','annual']]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(4500);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://test.invalid/');
  for(const path of ['style.css','v122-intelligence.css'])await page.addStyleTag({path});
  await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
  await page.evaluate(({platform,plan})=>{
   document.getElementById('testingNotice').remove();
   cloudUser={uid:'sample'};auth={currentUser:cloudUser};cloudReady=true;tab='more';moreTab='account';
   if(platform!=='web'){
    window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{}};
    document.documentElement.classList.add('native-app','native-'+platform);
   }
   webSubscriptionAccess={owner:'sample',plan,paidThroughMs:null,checkedAt:Date.now()};
   mobileAccess={...webSubscriptionAccess,mode:plan==='free'?'free':'premium'};
   books=[];settings={...defaults(),theme:plan==='free'?'Lavender':'Garden',userProfile:{firstName:'Alex',lastName:'Lee'}};
   applyTheme(settings,false);
   connectionCall=async()=>({connections:[]});
   document.querySelector('#app').innerHTML='<h2>Manage</h2><section class="card"><h3>Cloud Account</h3></section>';
   if(plan!=='free')profileAppearancePanel();
   organizeMore();
  },{platform,plan});
  const visit=async section=>{
   await page.getByRole('button',{name:'Menu',exact:true}).click();
   const target=page.locator('#moreTabList [data-more="'+section+'"]');
   if(section==='guide')assert.equal(await target.textContent(),'Icons & Badges');
   await target.click();
  };
  if(plan!=='free'){
   await visit('profile');
   const layout=await page.locator('.profile-photo-row').evaluate(row=>{
    const box=row.getBoundingClientRect(),photo=row.querySelector('.profile-avatar').getBoundingClientRect();
    return {center:Math.abs(photo.x+photo.width/2-box.left-box.width/4)<1&&Math.abs(photo.y+photo.height/2-box.top-box.height/2)<1,
     controls:[...row.querySelector('.profile-actions').children].map(el=>{
      const b=el.getBoundingClientRect();return Math.abs(b.width-box.width/2)<1&&Math.abs(b.right-box.right)<1;
     })};
   });
   assert.deepEqual(layout,{center:true,controls:[true,true,true]});
  }
  await visit('guide');
  const guide=page.locator('.symbols-guide'),expanded=guide.locator('details[open]');
  assert.equal(await guide.isVisible(),true);assert.equal(await expanded.count(),0);
  assert.equal(await guide.locator('summary').count(),10);
  assert.equal(await guide.locator('.activity-badge').count(),2);
  for(const summary of await guide.locator('summary').all()){
   await summary.click();
   await page.waitForFunction(()=>document.querySelectorAll('.symbols-guide details[open]').length===1);
   assert.equal(await expanded.locator('summary').textContent(),await summary.textContent());
   if(await summary.textContent()==='Book Details & Notes'){
    const rating=expanded.locator('.star-shape svg');
    assert.equal(await rating.count(),5);
    assert.ok((await rating.first().boundingBox()).width>12);
   }
   const overflow=await guide.evaluate(el=>el.scrollWidth-el.clientWidth);
   assert.ok(overflow<=1);
  }
  const filter=guide.getByRole('searchbox',{name:'Search icons and badges'});
  await filter.fill('ISBN');assert.equal(await guide.locator('details:visible').count(),1);
  await filter.fill('unused-test-no-match');assert.equal(await guide.locator('details:visible').count(),0);
  assert.equal(await guide.getByText('No matching icons or badges.').isVisible(),true);
  await visit('account');assert.equal(await guide.isVisible(),false);
  await visit('guide');assert.equal(await expanded.count(),0);
  assert.equal(await filter.inputValue(),'');assert.equal(await guide.locator('details:visible').count(),10);
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),width,platform,plan,'Manage guide accordion and profile layout');
  await page.close();
 }
 }finally{await browser.close()}
}
})().catch(error=>{console.error(error);process.exitCode=1});
