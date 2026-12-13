'use strict';
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
const script=fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0];

async function exercise(browser,platform){
 const touch=platform==='android';
 const page=await browser.newPage({viewport:{width:390,height:744},hasTouch:touch,isMobile:touch});
 page.setDefaultTimeout(6500);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 try{
  await page.route('**/*',r=>r.request().url()==='https://test.invalid/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://test.invalid/');
  await page.addStyleTag({path:'style.css'});
  await page.addScriptTag({content:script});
  await page.evaluate(platform=>{
   document.getElementById('testingNotice').remove();
   document.getElementById('nav').innerHTML='<button>Home</button><button>Library</button>';
   const app=document.getElementById('app');
   if(platform!=='web'){
    document.documentElement.classList.add('native-app','native-'+platform);
    const shell=document.createElement('div');shell.id=platform+'-scroll-shell';
    app.before(shell);shell.append(app);window.homeScroll=shell;
   }else window.homeScroll=document.scrollingElement;
   window.dragTrace=[];
   for(const type of ['pointerdown','pointerup','pointermove','pointercancel','mouseup','lostpointercapture','blur']){
    window.addEventListener(type,e=>{dragTrace.push([type,e.pointerId,e.buttons,e.clientY,e.target.className]);if(dragTrace.length>9)dragTrace.shift()});
   }
   initializePinnedHeader();
   cloudUser={uid:'test'};auth={currentUser:cloudUser};cloudReady=true;
   webSubscriptionAccess={owner:'test',plan:'annual',paidThroughMs:null};
   settings={...defaults(),homeTiles:Object.keys(homeTileLabels),showReadingStreak:true,goals:{[yearNow]:40},
    homeRows:['reading','recent'].map(kind=>({kind,source:'own'}))};
   books=Array.from({length:8},(_,i)=>({id:'sample'+i,title:'Sample '+i,author:'Reader',format:'Paperback',
    status:'Reading',currentPage:20,pages:100,readings:[],owned:true,added:today()}));
   commit=async()=>true;home();
  },platform);
  const cdp=touch?await page.context().newCDPSession(page):null;
  const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y,id:10}]});
  const move=(x,y)=>touch?send('touchMove',x,y):page.mouse.move(x,y);
  const up=()=>touch?send('touchEnd'):page.mouse.up();
  const press=async selector=>{
   const item=page.locator(selector);
   await item.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   const box=await item.boundingBox(),x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
   if(touch)await send('touchStart',x,y);
   else{await page.mouse.move(x,y);await page.mouse.down()}
   await page.locator(selector+'.order-selected').waitFor();
  };
  const scrollTop=()=>page.evaluate(()=>homeScroll.scrollTop);
  const still=async()=>{
   await page.waitForTimeout(70);
   const a=await scrollTop();await page.waitForTimeout(150);
   assert.ok(Math.abs(a-await scrollTop())<=1,'scroll continued without an edge hold');
  };
  const clear=async()=>{
   await page.waitForFunction(()=>!document.querySelector('.home-order-slot,.order-moving,.drop-before,.drop-after'));
   await still();
  };
  const tile='[data-home-tile=physical]',slider='[data-home-row="1"]',goal='[data-summary=physical]';
  const order=()=>page.locator('.home-layout > :is([data-home-tile],[data-summary],[data-home-row]):visible').evaluateAll(
   els=>els.map(el=>el.dataset.homeTile?'t:'+el.dataset.homeTile:el.dataset.summary?'g:'+el.dataset.summary:'s:'+el.dataset.homeRow));
  const original=await order();
  assert.equal(original.at(-1),'s:1');
  // A single move, then no additional pointer events as the page scrolls.
  await press(tile);
  const start=await scrollTop();await move(190,740);
  await page.waitForFunction(y=>homeScroll.scrollTop>y+250,start);
  const lifted=await page.locator(tile+'.order-moving').boundingBox();
  assert.ok(lifted&&lifted.y+lifted.height>720,'held item must stay in view');
  await move(180,410);await still();
  assert.deepEqual(await order(),original,'must not reorder before release');
  await move(180,3);await page.waitForFunction(()=>homeScroll.scrollTop===0);
  await move(180,740);await page.waitForFunction(()=>homeScroll.scrollTop+homeScroll.clientHeight>=homeScroll.scrollHeight-1);
  await up();await clear();
  assert.equal((await order()).at(-1),'t:physical');
  await page.locator('[data-undo]').click();assert.deepEqual(await order(),original);
  await press(slider);await move(190,2);await page.waitForFunction(()=>homeScroll.scrollTop===0);
  await up();await clear();assert.equal((await order())[0],'s:1');
  await page.locator('[data-undo]').click();
  if(touch){await press(goal);await move(180,741)}
  else{
   // Inject cancellation separately from the automation driver's mouse,
   // which cannot emulate a hardware release outside a blurred WebView.
   await page.locator(goal).evaluate(el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});
    const r=el.getBoundingClientRect();
    const fire=(name,x,y)=>el.dispatchEvent(new PointerEvent(name,{bubbles:true,pointerId:42,isPrimary:true,button:0,buttons:1,clientX:x,clientY:y}));
    fire('pointerdown',r.left+r.width/2,r.top+r.height/2);fire('pointermove',180,741);
   });
  }
  await page.waitForFunction(()=>homeScroll.scrollTop>140);
  if(touch)await send('touchCancel');else await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await clear();assert.deepEqual(await order(),original,'cancel must leave order unchanged');
  await press(goal);await move(190,741);
  await page.waitForFunction(()=>homeScroll.scrollTop+homeScroll.clientHeight>=homeScroll.scrollHeight-1);
  await up();await clear();assert.equal((await order()).at(-1),'g:physical');
  await page.locator('.home-order-bar [data-save]').click();
  await page.locator('.home-order-bar').waitFor({state:'detached'});
  assert.equal((await order()).at(-1),'g:physical');
  assert.deepEqual(errors,[]);
  console.log('PASS',platform,'stationary edge hold, reverse, stop, drop, undo, cancel and save with tile, slider and goal');
 }catch(error){
  console.error(platform,await page.evaluate(()=>({scroll:window.homeScroll?.scrollTop,max:window.homeScroll?.scrollHeight-window.homeScroll?.clientHeight,
   trace:window.dragTrace,active:document.querySelector('.order-selected')?.className,target:document.querySelector('.drop-before,.drop-after')?.className})));
  throw error;
 }finally{await page.close()}
}
(async()=>{
 for(const [engine,platform] of [[chromium,'android'],[webkit,'ios'],[chromium,'web']]){
  const browser=await engine.launch();
  try{await exercise(browser,platform)}finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
