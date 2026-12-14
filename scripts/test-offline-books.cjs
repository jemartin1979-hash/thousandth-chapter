const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
const segment=src.slice(src.indexOf('const ownershipFields='),src.indexOf('const replacementGrades='))+src.slice(src.indexOf('const defaults='),src.indexOf('async function importLegacy'));
const isbn=src.slice(src.indexOf('function cleanISBN('),src.indexOf('async function fetchJSON('));
const media=src.slice(src.indexOf('const media='),src.indexOf('const physical='));
const copies=x=>JSON.parse(JSON.stringify(x));
const disk=new Map(),server=new Map(),status=[],timers=[];
let fail=false,approved=true,storageFail=false,failOnce=false;
const db={transaction(){const t={error:null,abort(){t.onabort?.()},objectStore(){return {get(k){const r={};queueMicrotask(()=>{r.result=disk.has(k)?copies(disk.get(k)):undefined;r.onsuccess?.();if(!storageFail)t.oncomplete?.();else{t.error=Error('Disk full');t.onerror?.()}});return r},put(v,k){if(storageFail)throw Error('Disk full');disk.set(k,copies(v))}}}};return t}};
const snap=(k,v)=>({id:k,exists:()=>v!==undefined,data:()=>copies(v)});
const sdk={
 collection:(_,...p)=>p.join('/'),doc:(base,...p)=>typeof base==='string'?[base,...p].join('/'):p.join('/'),
 getDocFromServer:async p=>p.startsWith('approvedUsers/')?snap(p,{enabled:approved}):snap(p,server.get(p)),
 getDocsFromServer:async p=>({docs:[...server].filter(([k])=>k.startsWith(p+'/')).map(([k,v])=>snap(k.split('/').at(-1),v))}),
 runTransaction:async(_,fn)=>{if(failOnce){failOnce=false;throw Object.assign(Error('Transient network failure'),{code:'unavailable'})}if(fail)throw Object.assign(Error('No service'),{code:'unavailable'});let writes=[];await fn({get:async k=>snap(k,server.get(k)),set:(k,v)=>writes.push([k,copies(v)]),delete:k=>writes.push([k,undefined])});for(const [k,v] of writes)v===undefined?server.delete(k):server.set(k,v)}
};
const ctx={db,TextEncoder,navigator:{onLine:false},books:[],settings:{},console,modal:{open:false},$:()=>null,document:{createElement(){return {}},activeElement:null},setTimeout:(f,ms)=>{if(ms===0)timers.push(f);return 1},clearTimeout(){},cleanSearchText:x=>String(x).toLowerCase().trim(),bookGenres:b=>b.genres||[],toast(){},render(){},tab:'home'};
vm.createContext(ctx);vm.runInContext(segment+'\n'+isbn+'\n'+media+'\nupdateOfflineReview=()=>{};status=s=>log.push(s)',Object.assign(ctx,{log:status}));
const run=x=>vm.runInContext(x,ctx);
ctx.mockSDK=sdk;
const book=(id,title='A Book',author='An Author',isbn='9780140328721')=>({id,title,author,isbn,format:'Paperback',added:'2026-12-06',owned:true});
async function add(b){ctx.nextBook=b;await run('books=[...books,nextBook];cloudSave()')}
function remote(b,owner='a'){server.set('users/'+owner+'/books/'+b.id,copies(b))}
function state(owner='a'){return disk.get('offline-v1:'+owner)}
(async()=>{
 // Only transport failures permit an already verified session to use its own cache.
 for(const code of ['functions/unavailable','functions/deadline-exceeded','unavailable','firestore/unavailable']){
  assert.equal(run('networkFailure({code:'+JSON.stringify(code)+'})'),true,code);
 }
 for(const code of ['permission-denied','functions/permission-denied','functions/unauthenticated','functions/not-found']){
  assert.equal(run('networkFailure({code:'+JSON.stringify(code)+'})'),false,code);
 }
 run('mobileAccess={owner:"a",mode:"premium",paidThroughMs:null}');
 assert.equal(run('activeMobilePremium("a")'),true);
 assert.equal(run('activeMobilePremium("b")'),false);
 run('mobileAccess.paidThroughMs=Date.now()-1');
 assert.equal(run('activeMobilePremium("a")'),false);
 run('mobileAccess=null');
 run('cloudUser={uid:"a"};cloudReady=true;store={};sdk=mockSDK;settings=defaults();cloudBase={books:[],settings:clone(settings)}');
 await run('cacheSnapshot("a",{books:[],settings,hasSettings:true})');
 await add(book('local'));assert.equal(state().pending.length,1);assert.equal(server.size,0);
 // Cold start on cached account: the saved book remains present.
 run('pendingAdds=[];books=[];cloudBase={books:[],settings:defaults()}');
 await run('offlineRecord("a").then(s=>{pendingAdds=s.pending;adopt(s.snapshot)})');
 assert.equal(run('books[0].id'),'local');
 assert.equal(await run('offlineRecord("b").then(s=>s.pending.length)'),0);
 // New remote book is preserved; queued book is written only once.
 remote(book('other','Different','Different','9780061120084'));ctx.navigator.onLine=true;
 await run('syncPendingBooks()');assert.equal(state().pending.length,0);assert(server.has('users/a/books/local'));assert(server.has('users/a/books/other'));
 await run('syncPendingBooks()');assert.equal(server.size,2);
 // Late legacy data is ignored on read and cannot cause a spurious conflict or get written back.
 Object.assign(server.get('users/a/books/other'),{priority:'High',condition:'Fair'});
 await run('pullCloud().then(adopt)');
 assert.equal(run('books.some(b=>Object.hasOwn(b,"priority"))'),false);
 assert.equal(state().snapshot.books.some(b=>Object.hasOwn(b,'priority')||Object.hasOwn(b,'condition')),false);
 assert.equal(run('books.some(b=>Object.hasOwn(b,"condition"))'),false);
 await run('books.find(b=>b.id==="other").notes="Keep this note";cloudSave()');
 assert.equal(server.get('users/a/books/other').notes,'Keep this note');
 assert.ok(!Object.hasOwn(server.get('users/a/books/other'),'priority'));
 assert.ok(!Object.hasOwn(server.get('users/a/books/other'),'condition'));
 // Same ISBN added offline: no second server record before explicit review.
 ctx.navigator.onLine=false;run('offlineCached=true');await add({...book('dup'),notes:'Local note',genres:['Fantasy'],readings:[{finished:'2026-11-01'}]});
 ctx.navigator.onLine=true;await run('syncPendingBooks()');assert.equal(run('offlineConflicts.size'),1);assert.equal(state().pending.length,1);assert(!server.has('users/a/books/dup'));
 fail=true;await assert.rejects(run('resolveOfflineDuplicate(offlineConflicts.get("dup").local,offlineConflicts.get("dup").matches[0],"merge",{})'));assert.equal(state().pending.length,1);
 fail=false;await run('resolveOfflineDuplicate(offlineConflicts.get("dup").local,offlineConflicts.get("dup").matches[0],"merge",{})');
 assert.equal(state().pending.length,0);assert.equal(server.get('users/a/books/local').notes,'Local note');assert.equal(server.get('users/a/books/local').readings.length,1);assert(!server.has('users/a/books/dup'));
 // Keep cloud discards only after a successful comparison; device replaces the cloud ID.
 for(const action of ['cloud','device','both']){
  ctx.navigator.onLine=false;run('offlineCached=true');await add({...book('dup-'+action),notes:'Device '+action});
  ctx.navigator.onLine=true;await run('syncPendingBooks()');
  ctx.action=action;await run('resolveOfflineDuplicate(offlineConflicts.get("dup-"+action).local,offlineConflicts.get("dup-"+action).matches[0],action,{})');
  assert.equal(state().pending.length,0);
 }
 assert.equal(server.get('users/a/books/local').notes,'Device device');assert(server.has('users/a/books/dup-both'));
 // No account authorization -> no upload, queue retained.
 ctx.navigator.onLine=false;run('offlineCached=true');await add(book('pending','Another','Another','9780143127741'));
 ctx.navigator.onLine=true;approved=false;await run('syncPendingBooks()');assert.equal(state().pending.length,1);assert(!server.has('users/a/books/pending'));
 approved=true;fail=true;await run('syncPendingBooks()');assert.equal(state().pending.length,1);fail=false;
 await run('syncPendingBooks()');assert.equal(state().pending.length,0);
 // A previously uploaded identical record is acknowledged without a duplicate.
 ctx.navigator.onLine=false;run('offlineCached=true');const replay=book('replay','Replay','Replay','9780141187761');await add(replay);remote(replay);ctx.navigator.onLine=true;await run('syncPendingBooks()');assert.equal(state().pending.length,0);assert.equal(run('offlineConflicts.size'),0);
 // Disk failure never acknowledges save.
 ctx.navigator.onLine=false;storageFail=true;await assert.rejects(add(book('lost','Lost','Lost','9780307277671')));storageFail=false;assert.equal(state().pending.length,0);
 ctx.navigator.onLine=true;run('offlineCached=true;pendingAdds=[];books=clone(cloudBase.books)');const current=run('books[0]');assert.ok(current);ctx.edited={...current,notes:'Recovered Save'};failOnce=true;await run('books=books.map(b=>b.id===edited.id?edited:b);cloudSave()');assert.equal(server.get('users/a/books/'+current.id).notes,'Recovered Save');assert.equal(run('offlineCached'),false);
 // Exercise the real status renderer and transaction flow, including transient
 // activity, offline delivery, identity boundaries and account-tab recovery.
 const badge={classList:{contains:k=>k==='connection-status',remove(){},add(){}}};
 ctx.$=key=>key==='#cloudStatus'?badge:null;
 run(src.slice(src.indexOf('function status(s,'),src.indexOf('function cloudRefs(')));
 run("status(syncLabel())");
 assert.equal(badge.textContent,'Synced');
 const transaction=sdk.runTransaction;
 const badgeHistory=[];
 sdk.runTransaction=async(...args)=>{badgeHistory.push(badge.textContent);return transaction(...args)};
 failOnce=true;
 await run("books[0]={...books[0],notes:'Temporary retry'};cloudSave()");
 assert.deepEqual(badgeHistory,['Synced','Synced']);
 assert.equal(badge.textContent,'Synced');
 await add(book('queueTest','Queued Title','Other','9781982146702'));
 assert.equal(badge.textContent,'Synced');
 fail=true;await run('syncPendingBooks()');
 assert.equal(badge.textContent,'Disconnected');
 ctx.navigator.onLine=false;run('status(syncLabel())');ctx.navigator.onLine=true;
 run('status()');assert.equal(badge.textContent,'Disconnected');
 fail=false;await run('syncPendingBooks()');
 assert.equal(badge.textContent,'Synced');
 run("cloudUser={uid:'b'};status()");assert.equal(badge.textContent,'Disconnected');
 run("cloudUser={uid:'a'};status(syncLabel())");
 const actual=sdk.runTransaction;
 sdk.runTransaction=async()=>{throw Error('Rejected save')};
 await assert.rejects(run("books[0]={...books[0],notes:'Unconfirmed'};cloudSave()"));
 assert.equal(badge.textContent,'Disconnected');
 sdk.runTransaction=actual;
 run("mobileAccess={owner:'a',mode:'premium',paidThroughMs:null};books=clone(cloudBase.books)");
 ctx.document.querySelector=()=>null;
 Object.assign(ctx,{yearNow:new Date().getFullYear(),tab:'more',moreTab:'account',profileComplete:()=>true,startConnectedCache:()=>null,Capacitor:{isNativePlatform:()=>true}});
 let pulls=0;const fetchBooks=sdk.getDocsFromServer;
 sdk.getDocsFromServer=async(...args)=>{pulls++;return fetchBooks(...args)};
 await run('refreshCloud()');assert.equal(badge.textContent,'Synced');assert.equal(pulls,1);
 await run('refreshCloud()');assert.equal(pulls,1,'no extra reads on a healthy account');
 // Two failures used to consume the Account page's only chance at recovery.
 const normalRead=sdk.getDocsFromServer;
 const denied=()=>{throw Object.assign(Error('Read denied'),{code:'permission-denied'})};
 sdk.getDocsFromServer=denied;
 await run('refreshCloud(true)');assert.equal(badge.textContent,'Disconnected');
 await run('refreshCloud()');assert.equal(badge.textContent,'Disconnected');
 sdk.getDocsFromServer=normalRead;
 await run('refreshCloud()');assert.equal(badge.textContent,'Synced','Account must retry after a second failure');
 const recoveredPulls=pulls;
 await run('refreshCloud()');assert.equal(pulls,recoveredPulls,'no polling of a healthy Account page');
 // A foreground transient read failure recovers before declaring the device disconnected.
 let attempts=0;const during=[];
 sdk.getDocsFromServer=async ref=>{
  attempts++;during.push(badge.textContent);
  if(attempts===1)throw Object.assign(Error('Temporary failure'),{code:'unavailable'});
  return normalRead(ref)
 };
 await run('refreshCloud(true)');
 assert.deepEqual(during,['Synced','Synced']);assert.equal(badge.textContent,'Synced');
 // A persistent outage still reports Disconnected. Background refresh does no work.
 sdk.getDocsFromServer=async()=>{throw Object.assign(Error('Service down'),{code:'unavailable'})};
 await run('refreshCloud(true)');assert.equal(badge.textContent,'Disconnected');
 sdk.getDocsFromServer=normalRead;
 ctx.document.hidden=true;
 const whileHidden=pulls;
 await run('refreshCloud()');assert.equal(pulls,whileHidden);assert.equal(badge.textContent,'Disconnected');
 ctx.document.hidden=false;
 await run('refreshCloud()');assert.equal(badge.textContent,'Synced');
 // Firestore can lose its active target while the device sleeps.
 let disabled=0,enabled=0,conflict=true;
 sdk.disableNetwork=async()=>{disabled++};sdk.enableNetwork=async()=>{enabled++};
 sdk.getDocsFromServer=async ref=>{
  if(conflict){conflict=false;throw Object.assign(Error('Target ID already exists: 45'),{code:'already-exists'})}
  return normalRead(ref);
 };
 await run('refreshCloud(true)');
 assert.deepEqual([disabled,enabled,badge.textContent],[1,1,'Synced']);
 // Do not replace a local draft or invalidate a selected book while a reading log is open.
 ctx.document.querySelector=selector=>selector.includes('daily-body')?{}:null;
 const beforeLog=pulls;
 await run('refreshCloud(true)');assert.equal(pulls,beforeLog);
 ctx.document.querySelector=()=>null;
 // Confirm the network deadline has ended before local persistence starts.
 ctx.inFlight=0;ctx.cacheDeadlines=[];
 run(`
  const originalDeadline=offlineDeadline,originalSnapshot=cacheSnapshot;
  offlineDeadline=async(...args)=>{inFlight++;try{return await originalDeadline(...args)}finally{inFlight--}};
  cacheSnapshot=async(...args)=>{cacheDeadlines.push(inFlight);return originalSnapshot(...args)};
 `);
 await run('refreshCloud(true)');
 assert.deepEqual(ctx.cacheDeadlines,[0]);
 run('offlineDeadline=originalDeadline;cacheSnapshot=originalSnapshot');
 // Losing the foreground mid-request must not turn a sleeping app red.
 sdk.getDocsFromServer=async()=>{ctx.document.hidden=true;throw Object.assign(Error('Paused'),{code:'offline-timeout'})};
 await run('refreshCloud(true)');assert.equal(badge.textContent,'Synced');
 ctx.document.hidden=false;
 // A real offline signal is immediate. A successful refresh is required to recover.
 ctx.navigator.onLine=false;await run('refreshCloud()');assert.equal(badge.textContent,'Disconnected');
 ctx.navigator.onLine=true;run('status()');assert.equal(badge.textContent,'Disconnected');
 sdk.getDocsFromServer=normalRead;
 await run('refreshCloud()');assert.equal(badge.textContent,'Synced');
 // A reader may open the log while a request is in flight. Its book must
 // remain the exact same object so the save can check it for conflicts.
 const priorBook=run('books[0]');
 sdk.getDocsFromServer=async ref=>{
  ctx.document.querySelector=selector=>selector.includes('daily-body')?{}:null;
  return normalRead(ref)
 };
 await run('refreshCloud(true)');assert.strictEqual(run('books[0]'),priorBook);
 ctx.document.querySelector=()=>null;
 sdk.getDocsFromServer=normalRead;
 console.log('PASS: repeated failures, foreground recovery, background pause, target restart and reading-log draft protection');
 console.log('PASS: two badge states, retry without flicker, failed queue, offline, recovery, owner change and account refresh');
 console.log('PASS: persisted per-account queue, offline reopen, reconnect, duplicate review and all resolution choices, safe retry, approval and storage failure');
})().catch(e=>{console.error(e);process.exitCode=1});
