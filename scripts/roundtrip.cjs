'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const {resolveSubscriptionAccess}=require('./current/functions/subscription-access');
const tester=resolveSubscriptionAccess({store:'ttc-beta',environment:'production',plan:'lifetime',source:'billing',paidThroughMs:null,revoked:false});
const assets={};
for(const dir of ['old','current','recovery']){
 const read=p=>fs.readFileSync(dir+'/'+p,'utf-8');
 const code=read('app.js');
 assert.ok(code.includes('acknowledgeTestingNotice().then('));
 assets[dir]={html:read('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),
   js:code.slice(0,code.lastIndexOf('acknowledgeTestingNotice().then(')),css:read('style.css')};
}
for(const key of ['js','html','css'])assert.ok(assets.old[key]===assets.recovery[key].replaceAll('1.23.1','1.22.12'),key);
const key='users/a/books/',profile='users/a/preferences/library';
const book=(i)=>({id:'id'+i,title:'Volume '+i,author:'Writer '+i,notes:'Do not lose '+i,cover:'data:image/jpeg;base64,AAAB',
 owned:true,rating:4,added:'2026-01-01',price:'12.30',readings:[{started:'2026-01-05',finished:'2026-01-07',sessions:[{pages:11}]}],
 signaturePhoto:'signature '+i,insuranceDocuments:[{title:'receipt',image:'scan '+i}],custom:{kept:true},shelf:'Study'});
async function exercise(engine,platform){
 const browser=await engine.launch(process.env.CHROMIUM_PATH&&engine===chromium?{executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']}:{});
 try{
 const page=await browser.newPage({viewport:{width:platform==='ios'?768:390,height:820},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8500);
 const initial={};
 for (const uid of ['a','b']){
  initial['approvedUsers/'+uid]={enabled:true,email:uid+'@example.test',joinedAt:1};
  initial['users/'+uid+'/preferences/library']={onboardingComplete:true,userProfile:{firstName:'Reader',lastName:uid,photo:''},
   libraryName:'Library '+uid,ownershipGoal:1000,customCollections:[{id:'fav',name:'Signed',bookIds:['id34']}],goals:{2026:42},
   virtualShelves:['Study'],privateField:{untouched:'yes'}};
 }
 for(let i=0;i<735;i++)initial[key+'id'+i]=book(i);
 initial['users/b/books/other']={id:'other',title:'Separate',author:'B',notes:'Private B'};
 let records=structuredClone(initial),version;
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:assets[version].html}):r.abort());
 const persisted=()=>page.evaluate(()=>Object.fromEntries(mem));
 const check=async count=>{
   const state=await page.evaluate(()=>({ready:cloudReady,count:books.length,who:cloudUser?.uid,out:document.querySelector('#app').innerText.slice(0,160),events:events.slice()}));
   assert.equal(state.ready,true,version+' '+JSON.stringify(state));assert.equal(state.count,count);assert.deepEqual(state.events,[]);
 };
 async function boot(ver,scenario='normal',uid='a'){
  version=ver;
  await page.goto('https://rehearsal.test/');
  await page.addStyleTag({content:assets[ver].css});
  await page.evaluate(({platform,uid,records,scenario,tester})=>{
   window.events=[];window.mem=new Map(Object.entries(records));window.writes=[];
   window.alert=m=>events.push('alert '+m);window.confirm=()=>false;
   window.online=scenario!=='offline';
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>online});
   window.Capacitor={getPlatform:()=>platform,isNativePlatform:()=>platform!=='web',Plugins:{
    FirebaseAuthentication:{signOut:async()=>{},getCurrentUser:async()=>({user:null})}}};
   const user={uid,email:uid+'@example.test',emailVerified:true,providerData:[{providerId:'password'}]};
   const session={currentUser:user,authStateReady:async()=>{}};
   const ref=(base,...p)=>[...(typeof base==='string'?[base]:[]),...p].join('/');
   const snap=path=>({id:path.split('/').at(-1),exists:()=>mem.has(path),data:()=>structuredClone(mem.get(path))});
   const fail=code=>{throw Object.assign(Error(code),{code})};
   window.TTC_TEST_CONFIG={projectId:'demo-ttc-subscriptions'};
   window.TTCFirebaseModules={app:{initializeApp:()=>({}),getApp:()=>({})},
    auth:{initializeAuth:()=>session,getAuth:()=>session,setPersistence:async()=>{},signOut:async()=>events.push('signed-out'),
     onAuthStateChanged:(_,listener)=>{window.started=listener(user)}},
    firestore:{getFirestore:()=>({}),doc:ref,collection:ref,getDocFromServer:async path=>snap(path),
     getDocsFromServer:async path=>{if(scenario==='cloud-down')fail('unavailable');return {docs:[...mem.keys()].filter(k=>k.startsWith(path+'/')).map(snap)}},
     onSnapshot:()=>()=>{},runTransaction:async(_,body)=>{
      const changes=[];await body({get:async p=>snap(p),set:(p,v,o)=>changes.push([p,v,o?.merge]),
       delete:()=>fail('Attempted deletion'),update:(p,v)=>changes.push([p,v,true])});
      for(const [p,v,m] of changes){
       if(!p.startsWith('users/'+uid+'/'))fail('Invalid write destination');
       mem.set(p,structuredClone(m?{...mem.get(p),...v}:v));writes.push(p)
      }
     }},
    functions:{getFunctions:()=>({}),httpsCallable:(_,name)=>async()=>{
     if(name==='getSubscriptionAccess'){
      if(scenario==='plan-down')fail('functions/unavailable');
      if(scenario==='plan-denied')fail('functions/permission-denied');
      return {data:tester};
     }
     if(/purchase|billing|delete|revoke/i.test(name))events.push(name);
     return {data:{}};
    }}};
  },{platform,uid,records,scenario,tester});
  await page.addScriptTag({content:assets[ver].js});
  await page.evaluate(async()=>{
   checkAndroidAtStartup=()=>{};initializeIOSUpdates=()=>{};initializeNativePush=()=>{};refreshWebUpdate=async()=>{};
   await startCloud();await window.started;clearInterval(refreshTimer);
  });
  await page.waitForFunction(()=>!offlineSyncOwner);
 }
 await boot('old');await check(735);assert.deepEqual(await persisted(),initial);
 await page.evaluate(async b=>{online=false; books.push(b);await cloudSave()},book(735));
 assert.deepEqual(await page.evaluate(async()=>(await offlineRecord('a')).pending),[book(735)]);
 await boot('current','offline');
 assert.deepEqual(await persisted(),initial);assert.deepEqual(await page.evaluate(async()=>(await offlineRecord('a')).pending),[book(735)]);
 assert.equal(await page.locator('#app button').count()>0,true);
 await boot('current');await check(736);records[key+'id735']=book(735);assert.deepEqual(await persisted(),records);
 assert.deepEqual(await page.evaluate(()=>writes),[key+'id735']);
 await page.evaluate(async()=>{books.find(b=>b.id==='id32').notes='New note from 1.23.0';await cloudSave()});
 records[key+'id32'].notes='New note from 1.23.0';assert.deepEqual(await persisted(),records);
 await boot('current','normal','b');await check(1);
 assert.deepEqual(await page.evaluate(()=>books.map(x=>x.id)),['other']);assert.deepEqual(await persisted(),records);
 if(platform!=='web'){
  for(const failure of ['offline','cloud-down','plan-down']){
   await boot('current',failure);
   const info=await page.evaluate(async()=>({ready:cloudReady,count:books.length,local:(await offlineRecord('a')).snapshot.books.length,events:events.slice(),message:document.querySelector('#app').innerText.slice(0,100)}));
   console.log(platform,failure,JSON.stringify(info));assert.equal(info.local,736);assert.deepEqual(info.events,[]);assert.deepEqual(await persisted(),records);
   await check(736);
  }
 }
 await boot('current','plan-denied');
 assert.equal(await page.evaluate(()=>cloudReady),false);
 assert.deepEqual(await persisted(),records);
 assert.deepEqual(await page.evaluate(async()=>(await offlineRecord('a')).snapshot.books.length),736);
 assert.deepEqual(await page.evaluate(()=>events),[]);
 await boot('current');await check(736);
 await page.evaluate(async b=>{online=false;books.push(b);await cloudSave()},book(736));
 await boot('recovery');await check(737);records[key+'id736']=book(736);
 assert.deepEqual(await persisted(),records);
 assert.deepEqual(await page.evaluate(()=>writes),[key+'id736']);
 await page.evaluate(async()=>{books.find(b=>b.id==='id400').notes='Edited on recovery';await cloudSave()});
 records[key+'id400'].notes='Edited on recovery';assert.deepEqual(await persisted(),records);
 await boot('recovery');await check(737);assert.deepEqual(await persisted(),records);
 assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
 console.log('PASS',platform,'1.22.12 -> 1.23.0 -> recovery. 735 records + both offline additions, photos, journals, archives, settings, profiles, edits and account isolation.');
 } finally{await browser.close()}
}
(async()=>{for(const p of ['android','ios','web'])await exercise(p==='ios'&&!process.env.CHROMIUM_PATH?webkit:chromium,p)})().catch(e=>{console.error(String(e.stack||e).slice(-1450));process.exitCode=1});
