const assert=require('node:assert/strict');
const {STARTUP_FALLBACK_MS,STARTUP_RECOVERY_MS,canRevealStartup,afterVisibleFrame,createLaunchRelease,scheduleStartupRecovery}=require('./startupPresentation');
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
 attempts=0;let finishLate;
 const stalled=createLaunchRelease({hide:()=>{attempts++;return new Promise(r=>{if(attempts===1)finishLate=r});},schedule,cancel});
 await advance(STARTUP_FALLBACK_MS);assert.equal(attempts,1);
 for(let i=0;i<6;i++)await advance(100);
 assert.equal(attempts,4,"unsettled native hide receives bounded retries within 1800ms");await advance(100);assert.equal(tasks.size,0);
 finishLate();await tick();stalled();await advance(1000);assert.equal(attempts,4);
 attempts=0;let opened=0;
 const abandon=scheduleStartupRecovery(()=>opened++,schedule,cancel);
 await advance(STARTUP_RECOVERY_MS-1);assert.equal(opened,0);
 abandon();await advance(1);assert.equal(opened,0,"a completed or abandoned startup never shows stale recovery");
 const dismiss=scheduleStartupRecovery(()=>opened++,schedule,cancel);
 await advance(STARTUP_RECOVERY_MS);assert.equal(opened,1);
 await advance(STARTUP_RECOVERY_MS);assert.equal(opened,1,"recovery is one-shot, not an automatic retry loop");dismiss();
 console.log("PASS independent native splash watchdog, early release, bounded retries including nonsettling bridge, one-shot recovery");
 // Large cached libraries read the existing manifest with bounded local I/O.
 // Delay each read to prove concurrency rather than merely test final values.
 const {readSnapshot,writeSnapshot,PART_SIZE}=require("./snapshotStorage");
 const uid="startup-cache",key="snapshot",records=new Map();
 const documents=Array.from({length:1001},(_,i)=>({name:"doc-"+i,updateTime:"t",fields:{title:{stringValue:"Book "+i}}}));
 const record={schema:1,uid,count:documents.length,cursor:null,documents};
 const local={write:async(k,v)=>records.set(k,v),read:async k=>records.get(k)??null};
 await writeSnapshot(local,key,record);
 let active=0,peak=0,partReads=0;
 const delayed={...local,read:async k=>{
  if(k===key)return local.read(k);
  active++;peak=Math.max(peak,active);partReads++;
  try{await tick();return local.read(k);}finally{active--;}
 }};
 const restored=await readSnapshot(delayed,key,uid);
 assert.deepEqual(restored.record.documents,documents);
 assert.equal(partReads,Math.ceil(documents.length/PART_SIZE));
 assert.equal(peak,3,"bounded parallel local reads; do not enqueue every cache part");
 const manifest=JSON.parse(records.get(key)),part=key+"-part-2-"+manifest.parts[2].slot;
 const originalPart=records.get(part);
 records.set(part,JSON.stringify({...JSON.parse(originalPart),uid:"different-account"}));
 await assert.rejects(readSnapshot(delayed,key,uid),/Incomplete cached library part/);
 records.set(part,originalPart);
 assert.deepEqual((await readSnapshot(delayed,key,uid)).record.documents,documents);
 console.log("PASS 1,001 cached documents, 3 parallel local reads max, exact manifest order, corrupt/cross-account part rejection, no cache writes");

})().catch(e=>{console.error(e);process.exitCode=1});
