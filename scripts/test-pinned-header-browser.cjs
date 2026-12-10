const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
(async()=>{for(const [engine,platforms] of [[chromium,['web','android']],[webkit,['web','ios']]]){
 const browser=await engine.launch();try{for(const platform of platforms){
  const page=await browser.newPage({viewport:{width:390,height:740},hasTouch:true});
  try{
   await page.setContent(html);await page.addStyleTag({content:css});
   await page.evaluate(platform=>{if(platform!=='web')window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{}};document.querySelector('#testingNotice')?.remove()},platform);
   await page.addScriptTag({content:src.slice(0,src.lastIndexOf('acknowledgeTestingNotice().then('))});
   await page.evaluate(()=>{document.querySelector('#app').innerHTML='<h2>Library</h2>'+('<p style="height:64px">Book list item</p>'.repeat(50));document.querySelector('#nav').innerHTML='<button>Home</button><button>Library</button><button>Manage</button>'});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const header=page.locator('body > header'),nav=page.locator('#nav');const before=await header.boundingBox(),navBefore=await nav.boundingBox();assert.ok(before&&before.y>=0&&before.y+before.height<200,platform+' visible branded header');
   const scroll=()=>page.evaluate(platform=>{const el=platform==='web'?document.scrollingElement:document.getElementById(platform+'-scroll-shell');el.scrollTop=850;return el.scrollTop},platform);
   assert.ok(await scroll()>0);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const after=await header.boundingBox(),navAfter=await nav.boundingBox();assert.ok(Math.abs(before.y-after.y)<2&&Math.abs(before.height-after.height)<2,platform+' header remains pinned during scroll');assert.ok(Math.abs(navBefore.y-navAfter.y)<2,platform+' navigation remains pinned');
   if(platform!=='web')assert.equal(await page.locator('#'+platform+'-scroll-shell header').count(),0);
   await page.evaluate(()=>{document.querySelector('header small').textContent='A longer personal library name that can wrap'});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const changed=await header.boundingBox();assert.ok(Math.abs(changed.y-before.y)<2);
   const measured=await page.evaluate(()=>parseFloat(document.documentElement.style.getPropertyValue('--ttc-main-header-height')));assert.ok(Math.abs(measured-changed.height)<=1);
   console.log('PASS '+engine.name()+' '+platform+': branded header and bottom navigation stay visible while the library scrolls');
  }finally{await page.close()}
 }}finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1});
