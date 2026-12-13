const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),src=require('node:fs').readFileSync('app.js','utf8');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
function setup(){
 const calls={renders:0,writes:0,pulls:0,downloads:0,subscriptions:0,closed:0,decodes:0};
 const db=new Map(),listeners=new Map();
 const profile={firstName:'Test',lastName:'Reader'},prefs={userProfile:profile,onboardingComplete:true};
 const books=Array.from({length:700},(_,i)=>({id:String(i),title:'Book '+i,added:String(i+1000)}));
 const ctx=vm.createContext({navigator:{onLine:true},document:{hidden:false,querySelector:()=>null,
  createElement:()=>({getContext:()=>({drawImage(){}}),toDataURL:()=>'data:image/jpeg;base64,AAAA'})},
  console,URLSearchParams,location:{search:''},setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){},
  Capacitor:{isNativePlatform:()=>true,Plugins:{CapacitorHttp:{}}},yearNow:new Date().getFullYear(),
  tab:'home',modal:{open:false,querySelector:()=>null},books:[],settings:{},startConnectedCache(){},initializeNativePush(){},
  render(){calls.renders++},profileComplete:p=>!!p?.firstName,
  mock:{collection:()=> 'books',doc:()=> 'settings',getDocsFromServer(){calls.pulls++;throw Error('Unexpected poll')},
   onSnapshot(ref,opts,next,fail){
    assert.equal(opts.includeMetadataChanges,true);calls.subscriptions++;
    listeners.set(ref,{next,fail});
    return ()=>{calls.closed++;listeners.delete(ref)};
   }},
  dbRead:async(key,mutate)=>{
   if(mutate)db.set(key,structuredClone(mutate(db.get(key))));
   return structuredClone(db.get(key))
  },
  makeImage:async()=>{calls.downloads++;return {naturalWidth:720,naturalHeight:1080}},
  save:async()=>{calls.writes++},cover:b=>'<img src="'+b.cover+'">',esc:s=>s});
 const run=s=>vm.runInContext(s,ctx);
 run(part('const defaults=','async function importLegacy')+part('async function completeLibraryStartup','function bindFeatureAvailabilityAdmin')+
  ';sdk=mock;cloudUser={uid:"me"};auth={currentUser:cloudUser};mobileAccess={mode:"premium",owner:"me",paidThroughMs:null};'+
  'cacheSnapshot=save;deviceRecord=dbRead;status=s=>cloudStatus=s;catalogImagePixels=makeImage;');
 ctx.state={snapshot:{books:structuredClone(books),settings:run('defaults()'),hasSettings:true},pending:[]};
 Object.assign(ctx.state.snapshot.settings,prefs);
 function send(key='books',metadata={},changes=true){
  const snap=key==='books'?{docs:books.map(row=>({id:row.id,data:()=>{calls.decodes++;return {...row}}})),docChanges:()=>changes?[1]:[]}:
   {exists:()=>true,data:()=>({...prefs})};
  listeners.get(key).next({...snap,metadata});
 }
 return {run,ctx,books,prefs,calls,send,db,listeners};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('700-book warm launch paints before server confirmation and skips full reads on idle ticks',async()=>{
 const {run,calls,send,books,prefs,ctx}=setup();
 const ready=run('loadPersonalLibrary(cloudUser,state)');
 await tick();
 assert.equal(calls.renders,1);
 assert.equal(ctx.books.length,700);
 assert.match(run('cloudStatus'),/Checking/);
 send('books',{fromCache:true});send('settings');await tick();assert.equal(calls.writes,0);
 send('books',{hasPendingWrites:true});await tick();assert.match(run('cloudStatus'),/Checking/);
 send();await ready;
 assert.equal(run('cloudStatus'),'Cloud synced');assert.equal(calls.writes,0);
 const before=calls.decodes;assert.equal(before,700);
 for(let i=0;i<40;i++)await run('refreshCloud()');
 assert.equal(calls.pulls,0);assert.equal(calls.decodes,before);assert.equal(calls.subscriptions,2);
 assert.equal(calls.writes,0);assert.equal(calls.renders,1);
 ctx.modal.open=true;ctx.modal.dataset={};books[0].title='Edited Elsewhere';send();await run('refreshCloud()');
 assert.equal(ctx.books[0].title,'Book 0');
 ctx.modal.open=false;await run('refreshCloud()');
 assert.equal(ctx.books[0].title,'Edited Elsewhere');assert.equal(calls.writes,1);
 books.splice(5,1);send();prefs.libraryName='Updated Library';send('settings');await run('refreshCloud()');
 assert.equal(ctx.books.length,699);assert.equal(ctx.settings.libraryName,'Updated Library');
 run('stopLibraryWatch()');assert.equal(calls.closed,2);
});
test('cold start consumes the same server result once and detaches both listeners on sign-out',async()=>{
 const {run,calls,send,listeners}=setup();
 const start=run('loadPersonalLibrary(cloudUser,null)');send();send('settings');
 assert.equal((await start).books.length,700);assert.equal(calls.decodes,700);
 assert.equal(calls.subscriptions,2);assert.equal(calls.renders,0);
 const late=listeners.get('books').next;
 run('stopLibraryWatch();cloudUser=null');late({metadata:{}});
 assert.equal(run('libraryWatch'),null);assert.equal(calls.closed,2);
});
test('no fast path for wrong account, expired plan, transfer, onboarding or queued changes',()=>{
 for(const change of ['cloudUser.uid="other"','auth.currentUser={uid:"other"}','mobileAccess.owner="other"','mobileAccess.mode="free"','mobileAccess.paidThroughMs=1','mobileAccess.transfer={}','state.snapshot.settings.onboardingComplete=false','state.pending.push({id:"p"})','location.search="?section=sharing"']){
  const {run}=setup();assert.equal(run('canStartSavedHome({uid:"me"},state)'),true);
  run(change);assert.equal(run('canStartSavedHome({uid:"me"},state)'),false,change);
 }
});
test('one cover download shared across sliders, zero on reopen, invalidated by new URL, never shared between accounts',async()=>{
 const {run,ctx,calls,db}=setup();
 ctx.book={cover:'https://covers.openlibrary.org/b/id/4321-L.jpg'};
 run('startHomeThumbs("me")');
 assert.match(run('homeCoverMarkup(book)'),/data-home-cover=/);
 const results=await run('Promise.all(Array.from({length:5},()=>getHomeThumb(homeThumbs,book.cover)))');
 assert.equal(calls.downloads,1);assert.match(results[0],/^data:image\/jpeg/);
 run('stopHomeThumbs();startHomeThumbs("me")');await tick();
 assert.match(run('homeCoverMarkup(book)'),/src="data:image/);
 await run('getHomeThumb(homeThumbs,book.cover)');assert.equal(calls.downloads,1);
 assert.ok(ctx.book.cover.startsWith('https:'));
 ctx.book.cover+='?changed=1';await run('getHomeThumb(homeThumbs,book.cover)');assert.equal(calls.downloads,2);
 run('stopHomeThumbs();cloudUser.uid=mobileAccess.owner="other";startHomeThumbs("other")');await tick();
 assert.match(run('homeCoverMarkup(book)'),/data-home-cover/);
 assert.equal(db.size,1);assert.equal(db.get('home-covers-v1:me').length,2);
 run('stopHomeThumbs()');
});
test('thumbnail failure falls back to original and limits downloads and storage',async()=>{
 const {run,ctx,db}=setup();let active=0,max=0;
 ctx.loader=async src=>{if(src.includes('missing'))throw Error('offline');max=Math.max(max,++active);await tick();active--;return {naturalWidth:200,naturalHeight:300}};
 run('catalogImagePixels=loader;startHomeThumbs("me")');
 const missing='https://books.google.com/missing';
 assert.equal(await run('getHomeThumb(homeThumbs,"'+missing+'")'),missing);
 await run('Promise.all(Array.from({length:100},(_,i)=>getHomeThumb(homeThumbs,"https://books.google.com/"+i)))');
 run('stopHomeThumbs()');
 assert.equal(max,3);assert.equal(db.get('home-covers-v1:me').length,72);
});
