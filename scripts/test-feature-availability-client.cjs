const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
const code=source.slice(source.indexOf('function createFeatureAvailabilityRuntime('),source.indexOf('const featureAvailabilityCacheKey='));
const context=vm.createContext({setTimeout,clearTimeout});vm.runInContext(code,context);
const create=options=>context.createFeatureAvailabilityRuntime(options),same=value=>JSON.parse(JSON.stringify(value));
const defaults={emailPassword:true,google:true,apple:true,facebook:false,replacementLookup:false};
const config=(revision,flags={})=>({flags:{...defaults,...flags},revision});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 let time=100000,calls=0,reply,saved=[];
 const runtime=create({now:()=>time,fetchSettings:()=>{calls++;return new Promise(resolve=>{reply=resolve})},save:value=>saved.push(same(value))});
 assert.deepEqual(same(runtime.current()),config(0));assert.equal(runtime.available('facebook'),false);assert.equal(runtime.available('replacementLookup'),false);assert.equal(runtime.available('unknown'),false);
 const notices=[];runtime.subscribe(value=>notices.push(same(value)));
 const first=runtime.refresh({force:true}),second=runtime.refresh({force:true});await tick();assert.equal(calls,1,'Concurrent settings reads coalesce');
 reply(config(1,{facebook:true}));await Promise.all([first,second]);
 assert.equal(runtime.available('facebook'),true);assert.equal(notices.length,1);assert.equal(saved.at(-1).value.revision,1);assert.equal(runtime.fresh(),true);
 await runtime.refresh();assert.equal(calls,1,'Confirmed settings are reused for one minute');
 runtime.current().flags.facebook=false;assert.equal(runtime.available('facebook'),true,'Snapshots cannot mutate runtime state');
 assert.throws(()=>runtime.accept(config(1,{facebook:false})),/revision/);
 assert.throws(()=>runtime.accept({revision:2,flags:{...defaults,facebook:'yes'}}),/Invalid/);
 assert.throws(()=>runtime.accept({revision:2,flags:{...defaults,extra:true}}),/Invalid/);
 assert.throws(()=>runtime.accept(config(2,{emailPassword:false,google:false,apple:false})),/Invalid/);
 assert.equal(runtime.accept(config(0)).revision,1,'An older response cannot replace newer settings');
 time+=61000;const late=runtime.refresh({force:true});await tick();runtime.accept(config(3,{facebook:false,google:false}));reply(config(2,{facebook:true}));await late;
 assert.deepEqual(same(runtime.current()),config(3,{facebook:false,google:false}),'A stale in-flight read cannot undo an owner save');
 const cached=saved.at(-1);
 const offline=create({now:()=>time,load:()=>cached,online:()=>false,fetchSettings:()=>{throw Error('Should not fetch offline')}});
 assert.deepEqual(same(await offline.refresh()),cached.value,'Offline use preserves the last validated settings');
 await assert.rejects(offline.refresh({force:true,requireFresh:true}),/Unable to verify/);
 for(const bad of [null,{value:config(2),checkedAt:time+1},{value:config(2,{google:'false'}),checkedAt:time}]){
  const invalid=create({now:()=>time,load:()=>bad,fetchSettings:async()=>{throw Error('offline')}});
  assert.deepEqual(same(await invalid.refresh({force:true})),config(0),'Malformed/unavailable settings keep email and Google available with new integrations off');
  assert.equal(invalid.ready(),true,'An unavailable refresh permits a direct fallback login gesture');
 }
 const failed=create({now:()=>time,load:()=>cached,fetchSettings:async()=>{throw Error('unavailable')}});
 assert.deepEqual(same(await failed.refresh({force:true})),cached.value);
 await assert.rejects(failed.refresh({force:true,requireFresh:true}),/Unable to verify/);
 let release;const timeout=create({now:()=>time,timeout:10,fetchSettings:()=>new Promise(resolve=>{release=resolve})});
 assert.deepEqual(same(await timeout.refresh({force:true})),config(0));release(config(9,{facebook:true}));await tick();assert.deepEqual(same(timeout.current()),config(0),'A timed-out response cannot apply silently later');
 // A background refresh must not consume a fresh OAuth click's user gesture.
 let backgroundReply;const gesture=create({now:()=>time,fetchSettings:()=>new Promise(resolve=>{backgroundReply=resolve})});gesture.accept(config(1));
 const background=gesture.refresh({force:true});await tick();let immediate=false;gesture.refresh().then(()=>{immediate=true});await tick();assert.equal(immediate,true,'Fresh interaction reads do not wait for background network activity');backgroundReply(config(1));await background;
 let notified=0;const initial=create({now:()=>time,fetchSettings:async()=>config(0)});initial.subscribe(()=>notified++);await initial.refresh({force:true});assert.equal(notified,1,'Confirming unchanged defaults releases the preparation UI');
 // Exercise the actual email login handler with live availability changes.
 for(const mode of ['enabled','disabled','disabled-during-preflight']){
  let enabled=mode!=='disabled',signIns=0,renderAvailability;const nodes=new Map();
  const element=()=>({isConnected:true,hidden:false,disabled:false,textContent:'',value:'',addEventListener(){}});
  const get=selector=>{if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector)};
  const button=element(),form=get('#loginForm');form.querySelector=()=>button;
  get('#loginEmail').value='reader@example.net';get('#loginPassword').value='fixture-password';
  const ctx=vm.createContext({setTimeout,clearTimeout,cloudReady:false,document:{querySelector:get},$:get,applyRememberedTheme(){},registrationControls(){},providerControls(){},bindFeatureAvailabilityView(_element,render){renderAvailability=render},featureAvailable:()=>enabled,featureUnavailableMessage:()=> 'Email/password sign-in is currently turned off.',auth:{currentUser:null},
   requireFeatureAvailable:async()=>{if(mode==='disabled-during-preflight')enabled=false;if(!enabled)throw Error('Email/password sign-in is currently turned off.')},sdk:{signInWithEmailAndPassword:async()=>{signIns++}}});
  vm.runInContext(source.slice(source.indexOf("function loginScreen(message='')"),source.indexOf('function cloudPanel()'))+';loginScreen()',ctx);
  assert.equal(button.disabled,mode==='disabled');assert.equal(form.hidden,mode==='disabled','Admin-disabled email form is hidden');assert.equal(get('#emailLoginAvailability').hidden,true,'No disabled-email stub is shown');await form.onsubmit({preventDefault(){}});
  assert.equal(signIns,mode==='enabled'?1:0,'Disabled email login cannot reach Firebase');
  if(mode!=='enabled'){assert.equal(button.disabled,true);assert.equal(form.hidden,true);enabled=true;renderAvailability();assert.equal(form.hidden,false,'Re-enabling email restores its form without a rebuild')}
 }
 // Render the real public/account provider controls; visibility never changes provider records.
 function element(tag='div'){
  const el={tagName:tag,children:[],dataset:{},isConnected:true,hidden:false,disabled:false,textContent:'',className:'',
   append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},setAttribute(key,value){this[key]=value},remove(){this.isConnected=false}};
  Object.defineProperty(el,'innerHTML',{set(value){this.html=value;this.children=[]},get(){return this.html||''}});
  return el;
 }
 for(const platform of ['web','ios','android','unsupported']){
  const flags={...defaults,facebook:true},views=new Map(),user={uid:'reader',providerData:['password','google.com','apple.com','facebook.com'].map(providerId=>({providerId}))};
  const original=same(user),login=element(),account=element();
  const ctx=vm.createContext({document:{createElement:element},featureAvailable:key=>flags[key]===true,featureAvailabilityReady:()=>true,
   refreshFeatureAvailability:async()=>config(0,flags),bindFeatureAvailabilityView:(el,render)=>views.set(el,render),statusBadge:value=>Object.assign(element('span'),{textContent:value}),auth:{currentUser:user},
   Capacitor:{isNativePlatform:()=>platform!=='web',getPlatform:()=>platform}});
  vm.runInContext(source.slice(source.indexOf('function providerFor(id)'),source.indexOf('function parseGoodreadsCSV(')),ctx);
  ctx.login=login;ctx.account=account;vm.runInContext('providerControls(login,false,false);providerControls(account,true,false)',ctx);
  const buttons=()=>login.children.filter(el=>el.tagName==='button');
  const rows=()=>account.children[0].children.filter(el=>el.className==='row spread linked-method-row');
  assert.equal(buttons().length,3);assert.equal(rows().length,4);
  if(platform==='unsupported')assert.ok(buttons().every(el=>el.disabled),'Enabled but unsupported platform methods remain visible and disabled');
  flags.facebook=false;views.get(login)();views.get(account)();
  assert.equal(buttons().some(el=>el.textContent.includes('Facebook')),false,'Admin-disabled public Facebook entry is absent');
  assert.equal(rows().some(row=>row.children[0].textContent==='Facebook'),false,'Admin-disabled linked Facebook row is absent');
  flags.emailPassword=false;views.get(account)();
  assert.equal(rows().some(row=>row.children[0].textContent==='Email'),false,'Admin-disabled email account row is absent');
  assert.deepEqual(same(user),original,'Hiding a linked method must not unlink it or change the session');
  flags.emailPassword=true;flags.google=flags.apple=false;views.get(login)();
  assert.equal(login.hidden,true);assert.deepEqual(login.children,[],'No empty social-provider heading or layout gap remains');
  flags.google=true;views.get(login)();assert.equal(login.hidden,false);assert.equal(buttons().length,1,'Re-enabled providers appear from the existing live refresh listener');
 }
 // An initial settings read must not redraw an active unlink confirmation.
 let finishPreparation,renders=0;
 const panel={isConnected:true};
 const panelContext=vm.createContext({unlinkBusy:false,providerSignInBusy:false,bindFeatureAvailabilityView(){},featureAvailabilityReady:()=>false,
  refreshFeatureAvailability:()=>new Promise(resolve=>{finishPreparation=resolve}),addUnlinkControls(){renders++}});
 vm.runInContext(source.slice(source.indexOf('function providerControls('),source.indexOf('function parseGoodreadsCSV(')),panelContext);
 panelContext.panel=panel;vm.runInContext('providerControls(panel,true)',panelContext);assert.equal(renders,1);
 panelContext.unlinkBusy=true;finishPreparation(config(0));await tick();assert.equal(renders,1,'Pending unlink form must survive settings-read completion');assert.equal(panel._featureAvailabilityDirty,true);
 assert.match(source,/initializeFeatureAvailability\(\);const actionParams/);
 assert.match(source,/addEventListener\?\.\('visibilitychange',refresh\)/);
 console.log('PASS: default-off integrations, validated persistent cache, coalescing, fresh-read requirements, outage fallback, stale-response rejection, OAuth preparation and hidden admin-disabled login methods');
})().catch(error=>{console.error(error);process.exitCode=1});
