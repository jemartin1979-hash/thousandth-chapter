const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
let exits=0,listener,notices=[],renders=0,scroll=200,closed=0,backHook=0,clock=10;
const controls={'#year':{value:'2026',onchange(){}}},modal={open:false,dispatchEvent:()=>true},ctx={
 tab:'home',librarySource:'own',libraryFilters:{},listMode:'owned',pendingGenre:'',moreTab:'health',healthScope:'owned',healthCategory:'all',healthField:'',healthOnlyMissing:false,healthPage:0,healthScroll:false,cloudBusy:false,cloudReady:true,unlinkBusy:false,
 $:s=>controls[s],modal,window:{get scrollY(){return scroll},scrollTo(x,y){scroll=y}},requestAnimationFrame:f=>f(),render:()=>renders++,stopScan(){},closeModal(){closed++;modal.open=false},toast:s=>notices.push(s),Date:{now:()=>clock},Event:function(){},isAndroidNative:()=>true,Capacitor:{Plugins:{App:{addListener(name,f){assert.equal(name,'backButton');listener=f;return Promise.resolve()},exitApp(){exits++;return Promise.resolve()}}}}
};
vm.createContext(ctx);vm.runInContext(slice('const pageHistory=','const dashPaths=')+slice('const dashPaths=','function home()'),ctx);
const run=s=>vm.runInContext(s,ctx);
run('initializeAndroidBack()');assert.equal(typeof listener,'function');
run('go("library")');ctx.libraryFilters={search:'fantasy'};ctx.listMode='tbr';scroll=460;run('go("goals")');assert.equal(ctx.tab,'goals');listener();assert.equal(ctx.tab,'library');assert.equal(ctx.libraryFilters.search,'fantasy');assert.equal(ctx.listMode,'tbr');assert.equal(scroll,460);listener();assert.equal(ctx.tab,'home');assert.equal(scroll,200);
listener();assert.equal(exits,0);assert.match(notices.at(-1),/Press Back again/);clock+=1000;listener();assert.equal(exits,1);
clock+=4000;listener();clock+=3000;listener();assert.equal(exits,1);
modal.open=true;listener();assert.equal(closed,1);modal.open=true;modal._androidBack=()=>backHook++;listener();assert.equal(backHook,1);assert.equal(closed,1);
modal.open=false;controls['#requiredUpdateGate']={open:true};listener();assert.equal(exits,1);
const icons=run('["physical","digital","ebook","audio","tbr","wishlist","signed","firstEdition","arc","favorites","borrowed","bookClub","read"].map(dashIcon)');assert.equal(new Set(icons).size,13);assert(icons.every(x=>x.includes('stroke="currentColor"')));
for(const name of ['Owned Physical Books','Owned Digital Books','Owned eBooks','Owned Audiobooks','To Be Read','Signed Copies','First Editions'])assert(src.includes("['"+name+"',"),name);
assert(JSON.parse(fs.readFileSync('package.json')).dependencies['@capacitor/app']);assert(fs.readFileSync('style.css','utf8').includes('.native-android nav{padding:3px 4px 2px}'));
console.log('PASS: Android Back history, filter/scroll restoration, modal priority, two-press exit, required update blocking and unique dashboard icons');

// Windows packaging must stage every source consumed by the web build.
const windowsBuild=fs.readFileSync('scripts/build-play-aab.ps1','utf8');
const webBuild=fs.readFileSync('scripts/build.mjs','utf8');
const staged=new Set([...windowsBuild.match(/foreach \(\$name in @\(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]));
const required=[...webBuild.match(/for\(const f of \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
for(const file of required)assert(staged.has(file), 'Windows Play staging omits '+file);
console.log('PASS: Windows Play build stages all required web sources');
