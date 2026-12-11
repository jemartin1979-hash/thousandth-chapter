const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
assert(!JSON.parse(fs.readFileSync('package.json')).dependencies['@capacitor/app'],'Recovery must not load the new native App plugin');
assert(!src.includes('initializeAndroidBack'));
const windowBuild=fs.readFileSync('scripts/build-play-aab.ps1','utf8');
const webBuild=fs.readFileSync('scripts/build.mjs','utf8');
const staged=new Set([...windowBuild.match(/foreach \(\$name in @\(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]));
for(const [_,file] of webBuild.match(/for\(const f of \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g))assert(staged.has(file), 'Windows Play staging omits '+file);
function element(){return {textContent:'',innerHTML:'',children:[],dataset:{},style:{setProperty(){}},toggleAttribute(){},classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){},append(x){this.children.push(x)},querySelectorAll(){return []}}}
async function smoke(native,platform="android") {
 const els=new Map(),get=s=>{if(!els.has(s))els.set(s,element());return els.get(s)};
 let dbAttempted=0,acknowledge;
 const button={disabled:true,textContent:'I understand',addEventListener(name,fn){if(name==='click')acknowledge=fn}};
 const notice={open:true,addEventListener(){},close(){this.open=false},showModal(){this.open=true},querySelector(){return button}};
 const context={console:{warn(){},error(){}},document:{getElementById:id=>id==='testingNotice'?notice:null,querySelector:get,createElement:element,documentElement:element(),addEventListener(){}},window:{addEventListener(){}},localStorage:{getItem(key){return key==='ttc-testing-notice'?'1':null}},navigator:{},indexedDB:{open(){dbAttempted++;const r={error:Error('Simulated storage error')};queueMicrotask(()=>r.onerror());return r}},setTimeout,clearTimeout,setInterval:()=>0,fetch:async()=>{throw Error('offline')},location:{reload(){}},AbortSignal};
 if(native)context.Capacitor={isNativePlatform:()=>true,getPlatform:()=> platform,Plugins:{TTCUpdater:{setThemeStatusBar(){throw Error('Simulated native plugin failure')}}}};
 vm.createContext(context);
 const script=native&&platform==='ios'?src.replace('const iosTestFlightDistribution=false;','const iosTestFlightDistribution=true;'):native&&platform==='android'?src.replace('const playDistribution=false;','const playDistribution=true;'):src;
 const startup=vm.runInContext(script,context);
 assert.equal(dbAttempted,0,'Cold launch waits for acknowledgment');
 assert.equal(button.disabled,false);
 assert.equal(typeof acknowledge,'function');
 acknowledge();
 await startup;
 assert.equal(button.disabled,true);
 if(native) {
  assert.equal(vm.runInContext('supportsNativeGoogle()',context),true);
  const methods=vm.runInContext('usableRemainingMethods({providerData:[{providerId:"password"},{providerId:"google.com"}]},"password",true,"'+platform+'")',context);
  assert.equal(methods.join(','),'google.com','Native Google can be retained when disconnecting password');
 }
 assert.equal(dbAttempted,1,'Application should attempt library initialization');
 assert.match(get('#app').textContent,/Unable to connect: Simulated storage error/);
 assert.equal(get('#app').children.at(-1).textContent,'Retry');
 const icons=vm.runInContext('["physical","digital","ebook","audio","tbr","wishlist","signed","firstEdition","arc","favorites","borrowed","bookClub","read"].map(dashIcon)',context);
 assert.equal(new Set(icons).size,13);
}
(async()=>{await smoke(false);await smoke(true);await smoke(true,"ios");console.log('PASS: Full script startup in web, Play and iOS mock environments, native failure isolation, visible retry, unique collection icons and Windows build staging')})().catch(e=>{console.error(e);process.exitCode=1});
