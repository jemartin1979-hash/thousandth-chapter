const assert=require('node:assert/strict');
const {copyStartupSnapshot,scheduleStartupBackground,cachedStartupRoute}=require('./startupResponsiveness');
const cover='data:image/jpeg;base64,'+'A'.repeat(5_000_000);
const source={books:[{id:'personal',cover,notes:{nested:[1,undefined,3]}},{id:'second',cover}],settings:{theme:'Lavender',missing:undefined}};
const reference=JSON.parse(JSON.stringify(source));
const copy=copyStartupSnapshot(source);assert.deepEqual(copy,reference);assert.equal(copy.books[0].cover,cover);
copy.books[0].notes.nested[0]=2;assert.equal(source.books[0].notes.nested[0],1,"display clone cannot mutate retained repository");
const originalStringify=JSON.stringify;try{JSON.stringify=()=>{throw Error('No on-startup serialization');};assert.equal(copyStartupSnapshot(source).books[1].cover,cover);}finally{JSON.stringify=originalStringify;}
assert.throws(()=>copyStartupSnapshot(new Date()));
for(const route of ['Home','Library','Book Details','Manage','My Goals'])assert(cachedStartupRoute(route));
for(const route of ['Add Book','New Book','Edit Book','Borrowing & Lending','Shared Shelf','Notification History'])assert(!cachedStartupRoute(route));
assert(!cachedStartupRoute('Manage',{section:'sharing'}));assert(!cachedStartupRoute('Library',{filters:{source:'all'}}));assert(!cachedStartupRoute('Book Details',{snapshot:{id:'shared'}}));
let task,job,called=0,ms,timeout;const schedule=(fn,delay)=>{task=fn;ms=delay;return 1;},cancel=()=>{task=null;};
const idle=(fn,opt)=>{job=fn;timeout=opt.timeout;return 2;},cancelIdle=()=>{job=null;};
let stop=scheduleStartupBackground(()=>called++,{schedule,cancel,idle,cancelIdle});
assert.equal(called,0);assert.equal(ms,400);task();assert.equal(called,0);assert.equal(timeout,400);job();assert.equal(called,1);stop();
stop=scheduleStartupBackground(()=>called++,{schedule,cancel,idle,cancelIdle});task();const stale=job;stop();stale();assert.equal(called,1,"account switch cancels even queued idle work");
stop=scheduleStartupBackground(()=>called++,{schedule,cancel,idle:null,cancelIdle:null});task();assert.equal(called,2);stop();
console.log('PASS large local photo snapshots are independently copied without serialization; immediate cached navigation and protected route gates; bounded cancellable idle reconciliation');
