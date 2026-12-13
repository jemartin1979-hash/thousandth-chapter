'use strict';
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
const src=fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0];
async function exercise(browser,platform,width,height){
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,deviceScaleFactor:1.6,isMobile:platform!=='web'});
 const name=platform+'-'+width,errors=[];
 page.setDefaultTimeout(4500);
 page.on('pageerror',err=>errors.push(err.message));
 const insets=platform==='ios'?(width<600?[54,34]:[24,20]):[0,0];
 try{
  await page.route('**/*',r=>r.request().url()==='https://test.invalid/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://test.invalid/');
  await page.addStyleTag({path:'style.css'});
  await page.evaluate(platform=>{
   document.querySelector('#testingNotice').remove();
   if(platform!=='web')window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{}};
  },platform);
  if(platform==='ios')await page.addStyleTag({content:'html.native-ios body{padding-top:'+insets[0]+'px!important;padding-bottom:'+insets[1]+'px!important}'});
  await page.addScriptTag({content:src});
  await page.evaluate(platform=>{
   cloudUser={uid:'fixture'};auth={currentUser:cloudUser};cloudReady=true;
   const access={mode:'premium',owner:'fixture',plan:'annual',paidThroughMs:null,checkedAt:Date.now()};
   if(platform==='web')webSubscriptionAccess=access;else mobileAccess=access;
   settings={...defaults(),theme:'Garden',libraryName:"James’ Personal Library",goals:{[yearNow]:12}};
   books=[{id:'a',title:'A Quiet Harbor',author:'Nora Vale',format:'Audiobook',owned:true,status:'Reading',durationMinutes:244,listeningPercent:50,readings:[],demo:true}];
   tab='goals';commit=async()=>true;render();
   const pane=document.getElementById(platform+'-scroll-shell')||document.scrollingElement;
   pane.scrollTop=450;
   openReading(today());
  },platform);
  const log=page.locator('dialog[open] .daily-body'),popup=page.locator('dialog[open].book-photo-dialog');
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const check=async phase=>{
   await popup.waitFor();await settle();
   const rects=await page.evaluate(()=>{
    const h=document.querySelector('body > header').getBoundingClientRect(),r=document.querySelector('dialog[open].book-photo-dialog').getBoundingClientRect();
    return {gap:r.top-h.bottom,header:h.top,bottom:r.bottom,windowBottom:visualViewport.offsetTop+visualViewport.height,height:r.height};
   });
   const info=name+' '+phase+' '+JSON.stringify(rects);
   assert.ok(rects.gap>=6&&rects.gap<=11,info);
   assert.ok(rects.header>=insets[0]-1&&rects.height>0&&rects.bottom<=rects.windowBottom-insets[1]+1,info);
  };
  const capture=async key=>{
   if(platform==='ios'&&width===400){
    fs.mkdirSync('screens',{recursive:true});
    await page.screenshot({path:'screens/ios-'+key+'.jpg',type:'jpeg',quality:89,animations:'disabled'});
   }
  };
  const action=label=>popup.getByRole('button',{name:label,exact:true}).click();
  await check('automatic prompt');await capture('prompt');
  await action('No');await check('search');
  await log.locator('[type=search]').fill('Harbor');await log.locator('.daily-results button').first().click();
  await check('progress');await capture('progress');
  await page.evaluate(()=>{document.querySelector('body > header').style.paddingBottom='31px'});
  await check('changed header');
  await page.evaluate(()=>{document.querySelector('body > header').style.removeProperty('padding-bottom')});
  await log.locator('[name=listeningPercent]').focus();
  await page.setViewportSize({width,height:430});await check('short viewport with field focused');
  assert.equal(await log.locator('[name=listeningPercent]').inputValue(),'50');
  await page.setViewportSize({width:height,height:width});await check('rotated');
  await page.setViewportSize({width,height});await check('restored');
  await action('Finished');await check('review');await capture('review');
  await popup.locator('textarea').fill('A note');await page.setViewportSize({width,height:390});await check('short review');
  await page.setViewportSize({width,height});await action('Cancel');await popup.waitFor({state:'detached'});
  await page.evaluate(()=>{openReading(priorReadingDay(today()),true)});
  await check('streak day');await action('Cancel');await popup.waitFor({state:'detached'});
  await page.evaluate(()=>readingRecordedPopup());await check('confirmation');await action('OK');
  assert.deepEqual(errors,[]);console.log('PASS',name,'reading prompts, search, progress, notes and confirmation below resized header');
 }finally{await page.close()}
}
(async()=>{
 const failures=[];
 for(const [engine,platforms] of [[webkit,[['ios',400,838],['ios',768,1024],['web',390,844]]],[chromium,[['android',360,800],['web',1280,850]]]]){
  const browser=await engine.launch();
  try{
   for(const args of platforms){
    try{await exercise(browser,...args)}
    catch(err){console.error(engine.name(),...args,err);failures.push(args.join(' '))}
   }
  }finally{await browser.close()}
 }
 if(failures.length)throw Error('Reading dialog checks failed for '+failures.join(', '));
})().catch(err=>{console.error(err);process.exitCode=1});
