'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium,webkit}=require('playwright');
(async()=>{
 for(const engine of process.env.CHROMIUM_PATH?[chromium]:[chromium,webkit]){
  const browser=await engine.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  try{
   const page=await browser.newPage({viewport:{width:768,height:600},hasTouch:true,isMobile:true});
   const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
   await page.goto('https://test.invalid/');
   for(const path of ['style.css','v122-intelligence.css'])await page.addStyleTag({path});
   await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
   const result=await page.evaluate(async()=>{
    document.getElementById('testingNotice').remove();
    window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'ios',Plugins:{}};
    initializeIOSLayout();
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    cloudUser={uid:'test'};auth={currentUser:cloudUser};cloudReady=true;tab='home';
    mobileAccess={owner:'test',plan:'lifetime',mode:'premium',paidThroughMs:null};
    settings={...defaults(),theme:'Garden',userProfile:{firstName:'A',lastName:'B'},hideRecommendations:true,
     homeTiles:['physical','digital','read','tbr','wishlist','bookClub','signed','firstEdition','arc'],
     homeRows:['recent','tbr','wishlist','reading'].map(kind=>({kind,source:'own'}))};
    const book=i=>({id:'b'+i,title:'Example '+i,author:'Writer',owned:true,format:'Paperback',tbr:true,
     status:'Reading',added:new Date(1700000000000+i*1000).toISOString()});
    books=Array.from({length:30},(_,i)=>book(i));
    cloudBase=clone({books,settings});status('Checking for library updates…',{working:true});
    let calls=0,received=0;
    connectionCall=async()=>{calls++;return {sharedSync:1,connections:[]}};
    cacheSnapshot=async()=>{};profileComplete=()=>true;
    refreshSnapshot=async()=>({data:{books:[...books,book(30+received++)],settings:clone(settings),hasSettings:true}});
    render();await tick();
    const root=document.querySelector('.classic-dashboard'),shell=ttcScrollRoot();
    const track=root.querySelector('.ttc-glide-track'),tile=root.querySelector('[data-home-tile=physical] strong');
    if(!track||!tile)throw Error('Missing slider or tile fixture');
    shell.scrollTop=shell.scrollHeight;await tick();const top=shell.scrollTop;
    const old=tile.textContent,transform=track.style.transform;
    for(let i=0;i<45;i++){resumeConnectedCache();await refreshCloud()}
    render();await tick();
    const stable=top>0&&shell.scrollTop===top&&track.isConnected&&tile.isConnected&&tile.textContent===old&&
     track.style.transform!==transform&&root._ttcHomeView.pending;
    const personalCalls=calls;
    // Return via real tab navigation. Use a minimal unrelated destination.
    goals=()=>{$('#app').innerHTML='<p>Goals</p>'};go('goals');go('home');await tick();
    const current=document.querySelector('[data-home-tile=physical] strong').textContent;
    const recent=document.querySelector('[data-home-book]').dataset.homeBook;
    go('goals');settings.homeRows=[{source:'a'.repeat(64),kind:'recent'}];
    let remote={books:[book(1)],libraryName:'Guest'};
    startConnectedCache=()=>({refresh:()=>{},getHome:()=>remote});
    go('home');await tick();
    const shared=document.querySelector('[data-ttc-shared-shelf]'),oldCard=shared.querySelector('[data-home-book]');
    remote={books:[book(2)],libraryName:'Guest'};emitConnectedCache();
    const kept=oldCard?.isConnected;
    remote=null;emitConnectedCache();
    const cleared=shared.hidden&&!oldCard?.isConnected;
    const checkpoints=[];
    window.Capacitor=null;firebaseModule=async()=>({getFunctions:()=>({}),httpsCallable:()=>async arg=>{
     checkpoints.push(arg);return {data:{canUseWeb:true,paidThroughMs:null,bookSync:arg.bookSync?{version:1}:undefined}}
    }});sdk={getApp:()=>({})};
    await requireWebSubscription('test');await requireWebSubscription('test',true);
    return {stable,personalCalls,old,current,recent,received,kept,cleared,checkpoints,saved:webSubscriptionAccess.bookSync?.version};
   });
   assert.deepEqual(errors,[]);
   assert.deepEqual(result,{stable:true,personalCalls:0,old:'30',current:'75',recent:'b74',received:45,
     kept:true,cleared:true,checkpoints:[{bookSync:1},{}],saved:1});
   console.log('PASS',engine.name(),'45 Home updates, scroll and glide held, return uses latest state, shared revoke, idle calls, web subscription renewal');
  }finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
