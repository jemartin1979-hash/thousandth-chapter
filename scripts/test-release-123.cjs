const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
assert(!JSON.parse(fs.readFileSync('package.json')).dependencies['@capacitor/app'],'Recovery must not load the new native App plugin');
assert(!src.includes('initializeAndroidBack'));
assert(fs.readFileSync('index.html','utf8').includes('Starting The Thousandth Chapter'));
const windowBuild=fs.readFileSync('scripts/build-play-aab.ps1','utf8');
const webBuild=fs.readFileSync('scripts/build.mjs','utf8');
const staged=new Set([...windowBuild.match(/foreach \(\$name in @\(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]));
for(const [_,file] of webBuild.match(/for\(const f of \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g))assert(staged.has(file), 'Windows Play staging omits '+file);
function element(){return {textContent:'',innerHTML:'',children:[],style:{setProperty(){}},classList:{add(){},remove(){}},setAttribute(){},addEventListener(){},append(x){this.children.push(x)},querySelectorAll(){return []}}}
async function smoke(native) {
 const els=new Map(),get=s=>{if(!els.has(s))els.set(s,element());return els.get(s)};
 let dbAttempted=0;
 const context={console:{warn(){},error(){}},document:{querySelector:get,createElement:element,documentElement:element(),addEventListener(){}},window:{addEventListener(){}},localStorage:{getItem(){return null}},navigator:{},indexedDB:{open(){dbAttempted++;const r={error:Error('Simulated storage error')};queueMicrotask(()=>r.onerror());return r}},setTimeout,clearTimeout,fetch:async()=>{throw Error('offline')},location:{reload(){}},AbortSignal};
 if(native)context.Capacitor={isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{TTCUpdater:{setThemeStatusBar(){throw Error('Simulated native plugin failure')}}}};
 vm.createContext(context);
 const script=native?src.replace('const playDistribution=false;','const playDistribution=true;'):src;
 await vm.runInContext(script,context);
 assert.equal(dbAttempted,1,'Application should attempt library initialization');
 assert.match(get('#app').textContent,/Unable to connect: Simulated storage error/);
 assert.equal(get('#app').children.at(-1).textContent,'Retry');
 const icons=vm.runInContext('["physical","digital","ebook","audio","tbr","wishlist","signed","firstEdition","arc","favorites","borrowed","bookClub","read"].map(dashIcon)',context);
 assert.equal(new Set(icons).size,13);
}
(async()=>{await smoke(false);await smoke(true);console.log('PASS: Full script startup in web and Play mock environments, native failure isolation, visible retry, unique collection icons and Windows build staging')})().catch(e=>{console.error(e);process.exitCode=1});
