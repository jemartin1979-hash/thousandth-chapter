const assert=require("node:assert/strict");
const {openLiveLibrary,rootFor}=require("./liveLibrary");
const {createPreviewLease,validPreviewLease,validLocalPreview,readPreviewLease,resolveStartupPreview,writePreviewLease,clearPreviewLease,cachedLibrary,MAX_PREVIEW_MS,isTransientStartup}=require("./startupCache");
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
 await writePreviewLease(files,user,plan,now);assert(await readPreviewLease(files,user,now));
 let startupChecks=0,verificationNotices=0;
 const verify=async()=>{startupChecks++;return {...plan,bookSync:{fixture:true}}};
 const options={files,user,verify,onVerificationRequired:()=>verificationNotices++};
 const restored=await resolveStartupPreview(options);
 assert(restored.lease);assert.equal(restored.verifiedPlan,null);assert.equal(startupChecks,0);assert.equal(verificationNotices,0);
 // Old access freshness is not a reason to hide already-held personal data.
 // Unlike fresh access, the stale record grants no cloud permissions.
 const stale={...lease,checkedAt:now-MAX_PREVIEW_MS-1000,until:now-1000};
 const oldUser={...user,metadata:{lastSignInTime:new Date(now-2*MAX_PREVIEW_MS).toUTCString()}};
 stale.account={...stale.account,signedInAt:Date.parse(oldUser.metadata.lastSignInTime)};
 disk.set("ttc-startup-preview-v1-"+user.uid,JSON.stringify(stale));
 assert(!validPreviewLease(stale,oldUser,now));assert(validLocalPreview(stale,oldUser,now));
 assert(!validLocalPreview(stale,user,now));assert(!validLocalPreview(stale,{...oldUser,uid:"other"},now));
 assert(!validLocalPreview({...stale,plan:{...plan,paidThroughMs:now-1}},oldUser,now));
 const staleRestored=await resolveStartupPreview({...options,user:oldUser});
 assert(staleRestored.lease);assert.equal(staleRestored.verifiedPlan,null);assert.equal(startupChecks,0);assert.equal(verificationNotices,0);
 // A different sign-in session requires real verification before the cache.
 const renewed=await resolveStartupPreview(options);
 assert(renewed.lease);assert.equal(renewed.verifiedPlan.bookSync.fixture,true);assert.equal(renewed.lease.plan.bookSync,undefined);assert.equal(startupChecks,1);assert.equal(verificationNotices,1);
 assert.equal(JSON.parse(disk.get("ttc-startup-preview-v1-"+user.uid)).until,stale.until,"Do not persist the new lease until the repository safely opens");
 await assert.rejects(resolveStartupPreview({...options,verify:async()=>{throw Object.assign(Error("Revoked"),{status:"suspended"})}}),/Revoked/);
 let currentIdentity=true;
 await assert.rejects(resolveStartupPreview({...options,verify:async()=>{currentIdentity=false;return plan},guard:()=>{if(!currentIdentity)throw Error("Account changed.")}}),/Account changed/);
 const noEntitlement=await resolveStartupPreview({...options,verify:async()=>({...plan,canChangeBooks:false})});assert.equal(noEntitlement.lease,null);
 await clearPreviewLease(files,user.uid);assert.equal(await readPreviewLease(files,user,now),null);
 console.log("PASS zero blocking verification requests for fresh or stale same-session cache; different session gets one fresh verification; no preview on denial or known membership expiry");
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
 // Simulate the reported large library and an unavailable/slow verification.
 // No bulk reads are needed for first paint; only the existing local records.
 const largeDocs=Array.from({length:864},(_,i)=>doc("books/book"+i,{title:{stringValue:"Cached title "+i}}));
 disk.set(key+"-snapshot",JSON.stringify({...cache,count:largeDocs.length,documents:[...largeDocs,docs[1]]}));
 let stillAllowed=true;
 const denied=wait();let localReads=0,cloudReads=0,cloudWrites=0;
 const big=await openLiveLibrary({...args,allowed:uid=>uid===user.uid&&stillAllowed,files:{read:async k=>{localReads++;return files.read(k)},write:files.write},checkAccess:async()=>denied.promise,read:async()=>{cloudReads++;throw Error("Unexpected bulk read")},commit:async()=>{cloudWrites++;throw Error("Unexpected write")}});
 assert.equal(big.snapshot().books.length,864);assert.equal(localReads,3,"journal, manifest and optional local index only");assert.equal(cloudReads,0);
 const checking=big.syncStartup();assert.equal(big.snapshot().books.length,864);
 await assert.rejects(big.edit(big.snapshot().revision,d=>d.books=[]),/Reconnect/);
 // The app's definitive-denial handler removes and closes this repository.
 stillAllowed=false;big.close();denied.reject(Object.assign(Error("Revoked"),{status:"suspended"}));
 await assert.rejects(checking,/Revoked/);assert.throws(()=>big.snapshot(),/access ended/);
 assert.equal(cloudReads,0);assert.equal(cloudWrites,0);
 console.log("PASS 864 books appear from local cache before any cloud read; confirmed denial closes repository without exposing or mutating cloud data");
})().catch(e=>{console.error(e);process.exitCode=1});


(async()=>{
 const {readLaunchIndex,writeLaunchIndex,keyFor,MAX_INDEX_CHARS}=require("./launchIndex");
 const books=Array.from({length:1001},(_,i)=>({id:"b"+i,title:"Book "+i,notes:"x".repeat(1090),coverPhoto:"data:abc"}));
 const manifest={uid:"reader",schema:2,count:books.length,parts:Array.from({length:126},()=>({marker:"abc",slot:0}))};
 const disk=new Map([["library",JSON.stringify(manifest)]]);
 const files={read:async k=>disk.get(k),write:async(k,v)=>{assert(v.length<=MAX_INDEX_CHARS);disk.set(k,v)}};
 await writeLaunchIndex(files,"library",manifest,{books,settings:{home:true}});
 const read=()=>readLaunchIndex(files,"library","reader");
 const preview=await read();
 assert.equal(preview?.data.books.length,1001);
 assert.equal(preview.data.books[1000].title,"Book 1000");
 assert.equal(preview.data.books[0].coverPhoto,undefined);
 assert.equal(await readLaunchIndex(files,"library","other"),null);
 disk.set("library",JSON.stringify({...manifest,count:999}));assert.equal(await read(),null);
 disk.set("library",JSON.stringify(manifest));
 const part=keyFor("library")+"-chunk-1";
 disk.set(part,JSON.stringify({...JSON.parse(disk.get(part)),generation:"old"}));
 assert.equal(await read(),null);
 disk.delete(part);assert.equal(await read(),null);
 console.log("PASS large Home cache, wrong account, stale manifest and interrupted write");
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"../native/App.jsx"),"utf8");
 const shell=source.slice(source.indexOf("export function StartupShell"),source.indexOf("function LabelStartup"));
 assert(shell.includes("startup-retry"));
 assert(!shell.includes("<TextInput"),"Do not show a Library search field during Home restoration");
}
