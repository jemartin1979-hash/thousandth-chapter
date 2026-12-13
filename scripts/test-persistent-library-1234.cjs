'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const {bookChangeRecorder}=require('../functions-push/book-changes');
const {freeScanUsage}=require('../functions/free-scan-usage');
const src=fs.readFileSync('app.js','utf8');
const part=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)));
const code=part('const defaults=','async function importLegacy')+part('async function completeLibraryStartup','function bindFeatureAvailabilityAdmin');
class Timestamp{
 constructor(seconds,nanoseconds=0){this.seconds=seconds;this.nanoseconds=nanoseconds}
}
const doc=(id,value)=>({id,data:()=>structuredClone(value),exists:()=>value!==undefined});
function fixture(){
 // A restart gets a new app, auth state, Firestore listeners and heap.
 // Only the simulated server and IndexedDB survive.
 const books=new Map(),markers=new Map(),disk=new Map();
 let clock=100,serial=0,ready;
 const prefs={userProfile:{firstName:'Test',lastName:'Reader'},onboardingComplete:true};
 for(let i=0;i<700;i++)books.set(String(i),{title:'Book '+i,added:String(1000+i)});
 const server={
  collection(name){assert.equal(name,'users');return {doc(uid){
   assert.equal(uid,'reader');
   return {collection(key){
    assert.equal(key,'bookChangesV1');
    return {doc(id){return {set:async value=>markers.set(id,value)}}};
   }};
  }}},
  doc(path){assert.equal(path,'appConfig/bookChangesV1');return {
   async get(){return {data:()=>ready,readTime:new Timestamp(101,clock)}},
   async create(value){if(ready)throw Object.assign(Error('exists'),{code:6});ready=value}
  }}
 };
 const agent=()=>bookChangeRecorder({db:()=>server,serverTimestamp:()=>new Timestamp(101,clock)});
 const record=agent();
 const service=freeScanUsage({db:server,readAccess:async()=>({mobileLibrary:'premium',canUseWeb:true}),reject:code=>{throw Error(code)}});
 const grant=async(data={bookSync:1})=>(await service.access({auth:{uid:'reader'},data})).bookSync;
 async function change(id,title,sameTime=false){
  if(!sameTime)clock++;
  if(title==null)books.delete(id);else books.set(id,{title,added:String(1000+Number(id))});
  await record({id:String(++serial),params:{uid:'reader',bookId:id}});
 }
 async function launch({failBatch,failDisk=false,onRead}={}){
  const access=await grant();
  let payloads=0,full=0,batches=0,writes=0,subscriptions=0;
  const events=new Map();
  const tick=()=>{for(const cb of events.values())cb()};
  const sdk={
   collection:(_,...parts)=>parts.join('/'),doc:(_,...parts)=>parts.join('/'),
   documentId:()=>'__name__',where:(field,op,value)=>({field,op,value}),
   query:(path,filter)=>({path,...filter}),Timestamp,
   async getDocsFromServer(ref){
    const path=ref.path||ref;
    assert.equal(path,'users/reader/books');
    let ids;
    if(typeof ref==='string'){full++;ids=[...books.keys()]}
    else{
     assert.equal(ref.field,'__name__');assert.equal(ref.op,'in');
     assert.ok(ref.value.length>0&&ref.value.length<=30);
     batches++;ids=ref.value;
     if(failBatch===batches)throw Object.assign(Error('Offline'),{code:'offline-timeout'});
    }
    const docs=ids.filter(id=>books.has(id)).map(id=>doc(id,books.get(id)));
    payloads+=docs.length;
    if(onRead)await onRead({tick,books,batches,full});
    return {docs,metadata:{}};
   },
   onSnapshot(ref,opts,next){
    subscriptions++;
    const path=ref.path||ref;
    assert.equal(opts.includeMetadataChanges,true);
    assert.notEqual(path,'users/reader/books','a full listener would redownload the library on every launch');
    const send=()=>{
     if(path==='users/reader/preferences/library')return next({...doc('library',prefs),metadata:{}});
     assert.equal(path,'users/reader/bookChangesV1');assert.equal(ref.field,'changedAt');assert.equal(ref.op,'>=');
     const docs=[...markers].filter(([,m])=>m.changedAt.seconds>ref.value.seconds||
      m.changedAt.seconds===ref.value.seconds&&m.changedAt.nanoseconds>=ref.value.nanoseconds).map(([key,value])=>doc(key,value));
     next({docs,docChanges:()=>docs,metadata:{}});
    };
    events.set(path,send);queueMicrotask(send);return ()=>events.delete(path);
   }
  };
  const ctx=vm.createContext({URLSearchParams,location:{search:''},setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){},
   Capacitor:{isNativePlatform:()=>true},navigator:{onLine:true},document:{hidden:false,querySelector:()=>null},
   modal:{open:false,querySelector:()=>null},yearNow:new Date().getFullYear(),tab:'home',startConnectedCache(){},render(){},
   profileComplete:p=>!!p?.firstName,initializeNativePush(){},console:{warn:()=>{}},settings:{},books:[],
   inputs:{sdk,access},storage:async(key,mutate,empty)=>{
    const state=structuredClone(disk.get(key)??empty?.()??null);
    if(!mutate)return state;
    const value=mutate(state);if(failDisk)throw Error('full device');
    writes++;disk.set(key,structuredClone(value));return value;
   }});
  const run=s=>vm.runInContext(s,ctx);
  run(code+';sdk=inputs.sdk;auth={currentUser:{uid:"reader"}};cloudUser=auth.currentUser;'+
   'mobileAccess={owner:"reader",mode:"premium",paidThroughMs:null,bookSync:inputs.access};deviceRecord=storage;status=s=>cloudStatus=s');
  await run(`(async()=>{
   const state=await offlineRecord('reader');
   const data=await loadPersonalLibrary(cloudUser,state);
   if(data){adopt(data);await completeLibraryStartup(cloudUser)}
  })()`);
  const stats=()=>({payloads,full,batches,writes,subscriptions});
  return {stats,ctx,run,tick,close:()=>run('stopLibraryWatch()')};
 }
 return {disk,markers,books,grant,agent,change,launch,reset:()=>{ready.epoch='new-generation'}};
}
test('server advertises only after successful activation and markers contain no book data',async()=>{
 const f=fixture();
 assert.equal(await f.grant(),undefined);await f.change('0','Before');
 const access=await f.grant();assert.equal(access.version,1);assert.equal(await f.grant({}),undefined);
 await f.agent()({id:'retry',params:{uid:'reader',bookId:'0'}});
 assert.deepEqual(Object.keys(f.markers.get('0')).sort(),['changedAt','token']);
 assert.equal((await f.grant()).epoch,access.epoch);
});
test('cold restarts with 700 books transfer 700, 0, 3, 1, 0 deleted payloads, then 0',async()=>{
 const f=fixture();await f.change('0','First');
 let app=await f.launch();assert.equal(app.stats().full,1);assert.equal(app.stats().payloads,700);app.close();
 app=await f.launch();assert.deepEqual(app.stats(),{payloads:0,full:0,batches:0,writes:0,subscriptions:2});
 for(let i=0;i<40;i++)await app.run('refreshCloud()');
 assert.equal(app.stats().batches,0);app.close();
 await f.change('700','New A');await f.change('701','New B');await f.change('702','New C');
 app=await f.launch();assert.equal(app.stats().payloads,3);assert.equal(app.ctx.books.length,703);app.close();
 await f.change('20','Revision A');await f.change('20','Revision B');
 app=await f.launch();assert.equal(app.stats().payloads,1);assert.equal(app.ctx.books.find(b=>b.id==='20').title,'Revision B');app.close();
 await f.change('100',null);
 app=await f.launch();assert.equal(app.stats().payloads,0);assert.equal(app.stats().batches,1);
 assert.equal(app.ctx.books.some(b=>b.id==='100'),false);app.close();
 app=await f.launch();assert.equal(app.stats().payloads,0);assert.equal(app.stats().batches,0);assert.equal(app.ctx.books.length,702);app.close();
});
test('tied timestamps, late notifications, delete and re-add, and live changes do not lose books',async()=>{
 const f=fixture();await f.change('0','First');(await f.launch()).close();
 await f.change('12',null);let app=await f.launch();app.close();
 await f.change('1','Tied',true);await f.change('12','Recreated',true);
 app=await f.launch();assert.equal(app.stats().payloads,2);
 assert.equal(app.ctx.books.find(b=>b.id==='12').title,'Recreated');
 await f.agent()({id:'late-delete',params:{uid:'reader',bookId:'12'}});
 await f.change('90','Live edit');app.tick();await app.run('refreshCloud()');
 assert.equal(app.ctx.books.find(b=>b.id==='90').title,'Live edit');
 assert.equal(app.ctx.books.find(b=>b.id==='12').title,'Recreated');
 app.close();app=await f.launch();assert.equal(app.stats().payloads,0);app.close();
});
test('failed second batch and failed local persistence both retry from last durable checkpoint',async()=>{
 const f=fixture();await f.change('0','First');(await f.launch()).close();
 const before=structuredClone(f.disk.get('offline-v1:reader'));
 for(let i=0;i<31;i++)await f.change(String(i),'Edit '+i);
 let app=await f.launch({failBatch:2});assert.equal(app.stats().batches,2);
 assert.deepEqual(f.disk.get('offline-v1:reader'),before);assert.equal(app.ctx.books[0].title,'First');app.close();
 app=await f.launch({failDisk:true});assert.equal(app.stats().payloads,31);
 assert.deepEqual(f.disk.get('offline-v1:reader'),before);app.close();
 app=await f.launch();assert.equal(app.stats().payloads,31);assert.equal(app.stats().batches,2);
 assert.equal(app.ctx.books[0].title,'Edit 0');app.close();
 app=await f.launch();assert.equal(app.stats().payloads,0);app.close();
});
test('generation changes, invalid snapshots and account mismatches need a new baseline',async()=>{
 const f=fixture();await f.change('0','First');(await f.launch()).close();
 for(const mutate of [r=>delete r.snapshot.bookCursor,r=>r.snapshot.books.pop(),r=>r.snapshot.bookCursor.owner='someone-else',()=>f.reset()]){
  mutate(f.disk.get('offline-v1:reader'));
  const app=await f.launch();assert.equal(app.stats().full,1);assert.equal(app.ctx.books.length,700);app.close();
  const next=await f.launch();assert.equal(next.stats().payloads,0);next.close();
 }
});
test('an edit racing a batch is fetched again before advancing the saved checkpoint',async()=>{
 const f=fixture();await f.change('0','First');(await f.launch()).close();
 await f.change('0','First edit');
 const app=await f.launch({onRead:async({batches,tick})=>{
  if(batches===1){await f.change('0','Second edit');tick()}
 }});
 assert.equal(app.stats().batches,2);assert.equal(app.ctx.books[0].title,'Second edit');app.close();
 const next=await f.launch();assert.equal(next.stats().payloads,0);assert.equal(next.ctx.books[0].title,'Second edit');next.close();
});
test('a confirmed local save keeps the prior checkpoint and preserves a simultaneous remote edit',async()=>{
 const f=fixture();await f.change('0','First');const app=await f.launch();
 f.books.get('0').title='Local';
 await f.change('1','Remote');
 await app.run('books[0].title="Local";cacheSnapshot("reader",{books,settings,hasSettings:true})');
 app.close();const next=await f.launch();
 assert.equal(next.stats().full,0);assert.equal(next.stats().payloads,1);
 assert.equal(next.ctx.books[0].title,'Local');assert.equal(next.ctx.books[1].title,'Remote');next.close();
});
test('an offline launch may have a grant older than the last live change, but never another user’s cache',async()=>{
 const f=fixture();await f.change('0','First');const app=await f.launch();
 await f.change('1','Live');app.tick();await app.run('refreshCloud()');
 const state=structuredClone(f.disk.get('offline-v1:reader'));app.ctx.saved=state;
 app.run('configureBookFeed("reader",saved,inputs.access,true)');
 assert.equal(app.run('bookFeed.rows.length'),700);
 state.snapshot.bookCursor.owner='other';
 assert.equal(app.run('canStartSavedHome(cloudUser,saved)'),false);
 app.run('configureBookFeed("reader",saved,inputs.access,true)');
 assert.equal(app.run('bookFeed.rows'),null);app.close();
});
