const assert=require("node:assert/strict");
const {openLiveLibrary,rootFor}=require("./liveLibrary");
const {createPreviewLease,validPreviewLease,readPreviewLease,writePreviewLease,clearPreviewLease,cachedLibrary,MAX_PREVIEW_MS,isTransientStartup}=require("./startupCache");
const {fields}=require("./review");
const now=Date.now(),user={uid:"fixture",email:"member@example.invalid",emailVerified:true,metadata:{lastSignInTime:new Date(now-60000).toUTCString()},getIdToken:async()=>{throw Error("No real network")}};
const auth={currentUser:user},root=rootFor(user.uid),key="ttc-live-v1-"+user.uid;
const plan={sessionVerified:1,tier:"premium",mobileLibrary:"premium",canChangeBooks:true,canUseWeb:true,paidThroughMs:null};
const timestamp=new Date(now-1000).toISOString();
const doc=(path,f)=>({name:root+"/"+path,updateTime:timestamp,fields:f});
const docs=[doc("books/a",{title:{stringValue:"Cached book"}}),doc("preferences/library",{libraryName:{stringValue:"Fixture library"}}),doc("readingYears/2025",{year:{integerValue:"2025"},parts:{integerValue:"1"},revision:{stringValue:"fixture"}}),doc("readingYears/2025/pages/0",{revision:{stringValue:"fixture"},rows:{arrayValue:{values:[]}}})];
const cache={schema:1,uid:user.uid,count:1,cursor:null,documents:docs};
const disk=new Map([[key+"-snapshot",JSON.stringify(cache)]]);
const files={read:async k=>disk.get(k)??null,write:async(k,v)=>disk.set(k,v)};
const wait=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return{resolve,reject,promise}};
(async()=>{
 let lease=createPreviewLease(user,plan,now);
 assert(validPreviewLease(lease,user,now));
 assert(!validPreviewLease(lease,{...user,uid:"other"},now));
 assert(!validPreviewLease(lease,{...user,email:"other@example.invalid"},now));
 assert(!validPreviewLease(lease,{...user,emailVerified:false},now));
 assert(!validPreviewLease(lease,{...user,metadata:{lastSignInTime:new Date(now).toUTCString()}},now));
 assert(!validPreviewLease(lease,user,now+MAX_PREVIEW_MS));
 assert(!validPreviewLease(lease,user,now-1));
 assert.equal(createPreviewLease(user,{...plan,sessionVerified:undefined},now),null);
 const expiring=createPreviewLease(user,{...plan,paidThroughMs:now+1000},now);assert.equal(expiring.until,now+1000);
 assert(!validPreviewLease(expiring,user,now+1000));
 assert(createPreviewLease(user,{sessionVerified:1,tier:"free",mobileLibrary:"free",paidThroughMs:null},now));
 await writePreviewLease(files,user,plan,now);assert(await readPreviewLease(files,user,now));await clearPreviewLease(files,user.uid);assert.equal(await readPreviewLease(files,user,now),null);
 assert.equal(cachedLibrary(user.uid,cache).data.books[0].title,"Cached book");
 assert.throws(()=>cachedLibrary(user.uid,{...cache,count:2}),/Incomplete/);
 assert.throws(()=>cachedLibrary(user.uid,{...cache,documents:[...docs.slice(0,3)]}),/Incomplete/);
 assert.throws(()=>cachedLibrary(user.uid,{...cache,documents:[...docs,{...docs[0],name:rootFor("other")+"/books/x"}]}),/Invalid/);
 assert.throws(()=>cachedLibrary(user.uid,{...cache,documents:[...docs,docs[0]]}),/Invalid/);
 assert(isTransientStartup(Object.assign(Error("timeout"),{name:"TimeoutError"})));
 assert(!isTransientStartup(Object.assign(Error("permission denied"),{accessDenied:true,status:"unavailable"})));
 console.log("PASS session-scoped preview lease, plan expiry, clock rollback, account switch, missing and cross-account cache documents");
 let reads=0,checks=0,commits=0,authorized=false,gate=wait();
 const args={auth,allowed:uid=>uid===user.uid,files,cacheOnly:true,
  checkAccess:async()=>{checks++;await gate.promise;assert(authorized)},
  read:async(u,guard,report,signal,opts)=>{guard();reads++;assert(authorized);assert(opts.cache);return{data:{books:[{id:"a",title:"Updated book"}],settings:fields(docs[1].fields),years:{},alerts:{}},documents:new Map(docs.slice(0,2).map(d=>[d.name,d]))}},
  commit:async()=>{commits++;throw Error("Unexpected commit")}
 };
 let repo=await openLiveLibrary(args);
 assert.equal(repo.snapshot().books[0].title,"Cached book");assert.equal(reads,0);assert.equal(checks,0);
 const syncing=repo.syncStartup();
 await Promise.resolve();assert.equal(checks,1);assert.equal(reads,0);assert.equal(repo.snapshot().books[0].title,"Cached book");
 await assert.rejects(repo.edit(repo.snapshot().revision,d=>d.books=[]),/Reconnect/);assert.equal(commits,0);
 authorized=true;gate.resolve();const fresh=await syncing;
 assert.equal(fresh.books[0].title,"Updated book");assert.equal(reads,1);assert.equal(repo.snapshot().revision,2);
 assert.equal(await repo.refreshCloud(),null);assert.equal(reads,1);
 repo.close();
 // Invalid journals do not qualify for preview.
 disk.set(key,JSON.stringify({uid:user.uid,local:{},pending:{writes:[{}]}}));
 await assert.rejects(openLiveLibrary(args),/Invalid pending save/);assert.equal(reads,1);disk.delete(key);
 // A valid unacknowledged delete is retained, not applied from the cache.
 const pending={writes:[{delete:docs[0].name,currentDocument:{updateTime:timestamp}}],local:{},at:now};
 disk.set(key+"-snapshot",JSON.stringify(cache));disk.set(key,JSON.stringify({uid:user.uid,local:{},pending}));
 repo=await openLiveLibrary(args);assert.equal(repo.snapshot().books[0].title,"Cached book");assert.equal(repo.pendingSave(),null);
 assert.deepEqual(JSON.parse(disk.get(key)).pending,pending);await assert.rejects(repo.edit(repo.snapshot().revision,d=>d.books=[]),/Reconnect/);
 repo.close();disk.delete(key);
 // Account switch while the network is delayed cannot install a late result.
 gate=wait();authorized=false;repo=await openLiveLibrary(args);const switched=repo.syncStartup();
 auth.currentUser={...user,uid:"different"};authorized=true;gate.resolve();
 await assert.rejects(switched,/access ended/);assert.throws(()=>repo.snapshot(),/access ended/);
 repo.close();auth.currentUser=user;assert.equal(reads,1);
 console.log("PASS immediate local repository before any network, no writes while unverified, same repository reconciles in background, pending receipt retained, late switched-account result denied");
})().catch(e=>{console.error(e);process.exitCode=1});
