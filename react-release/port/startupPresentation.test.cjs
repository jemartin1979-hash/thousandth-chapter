const assert=require('node:assert/strict');
const {STARTUP_FALLBACK_MS,canRevealStartup,afterVisibleFrame,createLaunchRelease}=require('./startupPresentation');
assert(STARTUP_FALLBACK_MS>0&&STARTUP_FALLBACK_MS<=1500);
assert.equal(canRevealStartup({loading:true,repo:null,fallback:false}),false);
assert.equal(canRevealStartup({loading:true,repo:null,fallback:true}),true);
assert.equal(canRevealStartup({loading:false}),true);
assert.equal(canRevealStartup({loading:false,repo:{},fallback:false}),true);
function clock(){let next=0;const callbacks=new Map();return {request(fn){callbacks.set(++next,fn);return next},cancel(id){callbacks.delete(id)},frame(){const scheduled=[...callbacks.values()];callbacks.clear();for(const fn of scheduled)fn()}};}
const c=clock();let revealed=0;
let stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);
assert.equal(revealed,0);c.frame();assert.equal(revealed,0);c.frame();assert.equal(revealed,1);c.frame();assert.equal(revealed,1);stop();
stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);stop();c.frame();c.frame();assert.equal(revealed,1);
stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);c.frame();stop();c.frame();assert.equal(revealed,1);
console.log('PASS launch remains until meaningful layout/two frames, fallback bounded, cancelled/account-changed paint never invokes background callback');

(async()=>{
 const tick=()=>new Promise(r=>setImmediate(r));
 let now=0,next=0,attempts=0;
 const tasks=new Map();
 const schedule=(fn,delay)=>{tasks.set(++next,{fn,due:now+delay});return next;};
 const cancel=id=>tasks.delete(id);
 const advance=async ms=>{now+=ms;for(const [id,t] of [...tasks])if(t.due<=now){tasks.delete(id);t.fn();}await tick();};
 const release=createLaunchRelease({hide:async()=>{attempts++},schedule,cancel});
 await advance(STARTUP_FALLBACK_MS-1);assert.equal(attempts,0);
 await advance(1);assert.equal(attempts,1);release();await advance(2000);assert.equal(attempts,1);
 attempts=0;const early=createLaunchRelease({hide:async()=>{attempts++},schedule,cancel});early();early();await tick();
 assert.equal(attempts,1);await advance(2000);assert.equal(attempts,1);
 attempts=0;const retry=createLaunchRelease({hide:async()=>{if(++attempts<3)throw Error("native hide rejected")},schedule,cancel});
 await advance(STARTUP_FALLBACK_MS);assert.equal(attempts,1);
 await advance(100);assert.equal(attempts,2);
 await advance(100);assert.equal(attempts,3);retry();await advance(2000);assert.equal(attempts,3);
 attempts=0;createLaunchRelease({hide:async()=>{attempts++;throw Error("always fails")},schedule,cancel});
 await advance(STARTUP_FALLBACK_MS);for(let i=0;i<4;i++)await advance(100);
 assert.equal(attempts,4);assert.equal(tasks.size,0);
 console.log("PASS independent native splash watchdog, early release, bounded retries without layout/network");
})().catch(e=>{console.error(e);process.exitCode=1});
