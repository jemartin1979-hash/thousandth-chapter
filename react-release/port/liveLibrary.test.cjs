const assert=require("node:assert/strict");
const {openLiveLibrary,planWrites,rootFor,receiptState,applyReceipt,commitFirestore,readAffectedDocuments}=require("./liveLibrary");
const {fields}=require("./review");
const clone=structuredClone;
const user={uid:"tester-1",email:"tester@example.invalid",emailVerified:true,getIdToken:async()=>"test-token"};
const auth={currentUser:user},root=rootFor(user.uid),bookPath=root+"/books/book-a",prefs=root+"/preferences/library",notifications=root+"/preferences/notifications";
let version=1;
const time=()=>new Date(1760000000000+1000*(version++)).toISOString();
let docs=new Map([
 [bookPath,{name:bookPath,updateTime:time(),fields:{id:{stringValue:"book-a"},title:{stringValue:"A title"},pages:{integerValue:"200"},legacyStamp:{timestampValue:"2026-01-01T00:00:00Z"},notes:{stringValue:"private note"}}}],
 [prefs,{name:prefs,updateTime:time(),fields:{theme:{stringValue:"Lavender"},goals:{mapValue:{fields:{"2026":{integerValue:"10"}}}}}}],
 [notifications,{name:notifications,updateTime:time(),fields:{email_requiredUpdate:{booleanValue:true}}}]
]);
function data(){
 const books=[...docs.values()].filter(x=>x.name.startsWith(root+"/books/")).map(x=>({...fields(x.fields),id:x.name.split("/").at(-1)}));
 const years={};for (const [name,doc] of docs) if(/^\d{4}$/.test(name.slice((root+"/readingYears/").length))&&name.startsWith(root+"/readingYears/")){
  const meta=fields(doc.fields),rows=[];for(let i=0;i<meta.parts;i++)rows.push(...fields(docs.get(name+"/pages/"+i).fields).rows);
  years[meta.year]={...meta,rows}
 }
 return {books,settings:fields(docs.get(prefs)?.fields),alerts:fields(docs.get(notifications)?.fields),years};
}
const stored=new Map();
const files={read:async k=>stored.get(k)??null,write:async(k,v)=>stored.set(k,v)};
let reads=0,commits=0,accessChecks=0,fail="",switched=false,blockLoan=false;
const read=async(u,guard)=>{guard();assert.equal(u.uid,user.uid);reads++;return {data:data(),documents:clone(docs)}};
async function commit(u,writes,guard){
 guard();assert.equal(u.uid,user.uid);commits++;
 for(const w of writes){
  const name=w.delete||w.update.name;assert(name.startsWith(root+"/"));
  const d=docs.get(name);const p=w.currentDocument;
  if(!(p.exists===false?!d:d?.updateTime===p.updateTime)){const e=Error("changed on another device");e.rejected=true;throw e}
 }
 if(fail==="timeout-before")throw Error("timeout");
 const response=writes.map(()=>({updateTime:time()}));applyReceipt(docs,writes,response);
 if(fail==="timeout-after")throw Error("timeout");
 if(fail==="account-switch"){auth.currentUser={...user,uid:"other"};switched=true;guard()}
 return response;
}
async function open(){return openLiveLibrary({auth,allowed:uid=>uid===user.uid,files,defaults:{ownershipGoal:1000,goals:{}},read,commit,checkAccess:async()=>{accessChecks++},makeRevision:()=>time(),checkBookChanges:async(before,after)=>{if(blockLoan&&before.books.length>after.books.length)throw Error("Open loan")}})}
(async()=>{
 assert.throws(()=>rootFor(undefined));
 const before=data(),after=clone(before);
 after.books[0].title="Revised";
 after.settings.goals["2026"]=12;
 after.alerts.email_requiredUpdate=false;
 const planned=planWrites(user.uid,before,after,docs);
 assert.equal(planned.length,3);assert.deepEqual(planned[0].updateMask.fieldPaths,["title"]);
 assert(!Object.hasOwn(planned[0].update.fields,"legacyStamp"));assert.equal(planned[0].currentDocument.updateTime,docs.get(bookPath).updateTime);
 assert.equal(receiptState(planned,docs),"retryable");
 const invalid=clone(before);invalid.books[0].id="../escape";assert.throws(()=>planWrites(user.uid,before,invalid,docs),/Invalid/);
 const tooMany=clone(before);tooMany.books.push(...Array.from({length:401},(_,i)=>({id:"extra-"+i,title:"Book"})));assert.throws(()=>planWrites(user.uid,before,tooMany,docs),/Too many/);
 console.log("PASS release atomic scoped masks, legacy timestamp preservation, unsafe IDs and batch limits");
 // Actual writer: all new preferences are fields of the same existing
 // account settings document. No book or notification write is planned.
 const vm=require("node:vm"),prefSource=require("node:fs").readFileSync(require("node:path").join(__dirname,"../native/useEnhancementPrefs.js"),"utf8");
 const projection=vm.runInThisContext("(function(){"+prefSource.replace(/export /g,"")+";return {enhancementPrefs,enhancementPreferenceChanges,applyEnhancementPreferences}})()");
 const unchanged=clone(before);assert.equal(projection.applyEnhancementPreferences(unchanged.settings,{quickAdd:false,guideDismissed:false,challengeDecade:1990}),false);
 assert.deepEqual(planWrites(user.uid,before,unchanged,docs),[]);
 const preferenceDraft=clone(before);
 projection.applyEnhancementPreferences(preferenceDraft.settings,{quickAdd:true,guideDismissed:true,releaseReminders:true,challenges:{2026:{Genres:5,Authors:10}},challengeDecade:1980});
 const preferenceWrites=planWrites(user.uid,before,preferenceDraft,docs);
 assert.equal(preferenceWrites.length,1);assert.equal(preferenceWrites[0].update.name,prefs);
 assert.deepEqual(new Set(preferenceWrites[0].updateMask.fieldPaths),new Set(["gettingStartedDismissed","wishlistReleaseReminders","readingChallengeTargets","readingChallengeDecade"]));
 assert(!Object.hasOwn(preferenceWrites[0].update.fields,"theme"));
 const afterPreferenceDocs=clone(docs);applyReceipt(afterPreferenceDocs,preferenceWrites,[{updateTime:time()}]);
 assert.equal(projection.enhancementPrefs(fields(afterPreferenceDocs.get(prefs).fields)).quickAdd,undefined);
 assert.deepEqual(planWrites(user.uid,before,{...before,settings:{...before.settings,...projection.enhancementPreferenceChanges(before.settings,{quickAdd:true})}},docs),[]);
 assert.equal(projection.enhancementPrefs(fields(afterPreferenceDocs.get(prefs).fields)).challenges[2026].Authors,10);
 assert.deepEqual(planWrites(user.uid,preferenceDraft,clone(preferenceDraft),afterPreferenceDocs),[]);
 console.log("PASS all preference changes share one existing settings document write; repeated unchanged choices plan zero writes; other fields preserved");

 let repo=await open(),rev=repo.snapshot().revision;
 await repo.edit(rev,d=>{d.books[0].title="Saved";d.alerts.email_requiredUpdate=false});
 assert.equal(reads,1);assert.equal(commits,1);assert.equal(accessChecks,1);assert.equal(data().books[0].title,"Saved");assert.equal(docs.get(bookPath).fields.legacyStamp.timestampValue,"2026-01-01T00:00:00Z");
 assert.equal(data().settings.ownershipGoal,undefined);assert.equal(data().books[0].notes,"private note");
 await assert.rejects(repo.edit(rev,d=>d.books=[]),/Library changed/);
 await repo.edit(repo.snapshot().revision,d=>{d.feedbackDraft="Do not upload this draft"});
 assert.equal(commits,1);assert.equal(repo.snapshot().feedbackDraft,"Do not upload this draft");assert(!JSON.stringify([...docs.values()]).includes("Do not upload"));
 await repo.edit(repo.snapshot().revision,d=>{d.books.push({id:"new",title:"New Book",pages:123})});
 assert(docs.has(root+"/books/new"));
 await repo.edit(repo.snapshot().revision,d=>{d.books=d.books.filter(b=>b.id!=="new")});assert(!docs.has(root+"/books/new"));
 await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books=[]},null,"replace"),/not enabled/);assert.equal(data().books.length,1);
 console.log("PASS live saves add/edit/delete, notification settings, local-only drafts, one read and no full library query per save");
 // External write changes the revision, so no stale save can overwrite it.
 docs.get(bookPath).fields.title={stringValue:"Other device"};docs.get(bookPath).updateTime=time();
 await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books[0].title="Stale"}),/changed on another device/);
 assert.equal(data().books[0].title,"Other device");assert.equal(repo.pendingSave(),null);
 await repo.refreshCloud(true);assert.equal(repo.snapshot().books[0].title,"Other device");
 console.log("PASS concurrent edit rejection and explicit cloud refresh");
 // Timeout before server acknowledged: journal remains and is retryable after reopen.
 fail="timeout-before";
 await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books[0].title="Pending draft"}),/could not be confirmed/);
 assert.equal(repo.pendingSave().status,"retryable");await assert.rejects(repo.edit(repo.snapshot().revision,d=>d.books.pop()),/reviewed/);
 repo.close();fail="";repo=await open();assert.equal(repo.pendingSave().status,"retryable");
 await repo.resolvePending("retry");assert.equal(repo.snapshot().books[0].title,"Pending draft");assert.equal(repo.pendingSave(),null);
 console.log("PASS interrupted save journal survives restart, safe retry and no blind replay");
 // Timeout after server actually saved: when reopened the exact receipt matches, no duplicate write.
 fail="timeout-after";await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books[0].pages=205}),/could not be confirmed/);
 const count=commits;repo.close();fail="";repo=await open();assert.equal(repo.pendingSave(),null);assert.equal(repo.snapshot().books[0].pages,205);assert.equal(commits,count);
 console.log("PASS lost acknowledgement reconciles on restart without duplicate commit");
 // Third-party edit while pending: block retry; discard preserves separate recovery record.
 fail="timeout-before";await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books[0].title="Unsent"}),/could not be confirmed/);
 repo.close();docs.get(bookPath).fields.title={stringValue:"New remote"};docs.get(bookPath).updateTime=time();fail="";repo=await open();
 assert.equal(repo.pendingSave().status,"conflict");await assert.rejects(repo.resolvePending("retry"),/changed/);
 await repo.resolvePending("discard");assert.equal(repo.snapshot().books[0].title,"New remote");assert([...stored.keys()].some(k=>k.includes("-rejected-")));
 console.log("PASS unresolved conflict preserves original pending draft and never overwrites remote");
 await repo.edit(repo.snapshot().revision,d=>d.books.push({id:"loan-copy",title:"Loan copy",owned:true,format:"Paperback"}));
 fail="timeout-before";await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books=d.books.filter(b=>b.id!=="loan-copy")}),/could not be confirmed/);
 repo.close();fail="";blockLoan=true;repo=await open();await assert.rejects(repo.resolvePending("retry"),/Open loan/);
 assert(docs.has(root+"/books/loan-copy"));await repo.resolvePending("discard");blockLoan=false;
 console.log("PASS retry rechecks open loans before removing a copy");
 // Archive format is identical to prior beta storage layout and pages use same revision.
 await repo.edit(repo.snapshot().revision,d=>{d.years["2025"]={year:2025,state:"locked",goal:3,captured:"2026-01-01",rows:[{finished:"2025-12-05",book:{id:"book-a",title:"New remote",pages:205}}]}});
 const meta=fields(docs.get(root+"/readingYears/2025").fields),page=fields(docs.get(root+"/readingYears/2025/pages/0").fields);
 assert.equal(meta.parts,1);assert.equal(meta.revision,page.revision);assert.equal(meta.state,"locked");assert.equal(page.rows[0].book.pages,205);
 await repo.edit(repo.snapshot().revision,d=>{d.years["2025"]={year:2025,state:"editable",rows:[]}});
 assert(!docs.has(root+"/readingYears/2025/pages/0"));assert.equal(fields(docs.get(root+"/readingYears/2025").fields).parts,0);
 console.log("PASS existing readingYears metadata and pages, atomic lock/unlock and page removal");
 // No cross-account mutation or reading of another account after auth changes.
 auth.currentUser={...user,uid:"other"};await assert.rejects(repo.edit(repo.snapshot?.revision||1,d=>d.books=[]),/access ended/);repo.close();auth.currentUser=user;
 const other={...user,uid:"other"};auth.currentUser=other;await assert.rejects(open(),/required/);auth.currentUser=user;
 console.log("PASS verified user scope and account switch rejected");
 // Real REST adapter exercised with canonical HTTP 400 error envelopes,
 // Firestore revision preconditions, and exact batchGet document requests.
 const priorFetch=global.fetch;
 let commitsREST=0,readsREST=0,failREST="",expectedNames=[];
 global.fetch=async(url,opts)=>{
  assert.equal(opts.headers.Authorization,"Bearer test-token");
  const {writes,documents}=JSON.parse(opts.body);
  const ok=body=>({ok:true,status:200,json:async()=>body});
  const error=(status,code)=>({ok:false,status,json:async()=>({error:{status:code,message:"private server response must not appear"}})});
  if(url.endsWith("documents:batchGet")){
   readsREST++;assert.deepEqual(documents,expectedNames);
   return ok(documents.map(name=>docs.has(name)?{found:docs.get(name)}:{missing:name}));
  }
  assert(url.endsWith("documents:commit"));commitsREST++;
  if(failREST==="invalid")return error(400,"INVALID_ARGUMENT");
  if(failREST==="denied")return error(403,"PERMISSION_DENIED");
  for(const w of writes){
   const name=w.delete||w.update.name,doc=docs.get(name),p=w.currentDocument;
   if(!(p.exists===false?!doc:doc?.updateTime===p.updateTime))return error(400,"FAILED_PRECONDITION");
  }
  const results=writes.map(()=>({updateTime:time()}));applyReceipt(docs,writes,results);return ok({writeResults:results});
 };
 try{
  repo=await openLiveLibrary({auth,allowed:id=>id===user.uid,files,read,commit:commitFirestore,readAffected:readAffectedDocuments});
  const beforeReads=reads;
  // Another client updates an unrelated field in preferences. One exact
  // revision refresh and one masked retry, preserving that remote change.
  docs.get(prefs).fields.theme={stringValue:"Classic"};docs.get(prefs).updateTime=time();
  expectedNames=[prefs];
  await repo.edit(repo.snapshot().revision,d=>{d.settings.homeAnnualChart=true});
  assert.equal(data().settings.theme,"Classic");assert.equal(repo.snapshot().settings.theme,"Classic");
  assert.equal(data().settings.homeAnnualChart,true);assert.equal(reads,beforeReads);
  assert.equal(readsREST,1);assert.equal(commitsREST,2);assert.equal(repo.pendingSave(),null);
  // Old same-field edits must never be overwritten.
  docs.get(prefs).fields.homeAnnualChart={booleanValue:false};docs.get(prefs).updateTime=time();
  await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.settings.homeAnnualChart="different"}),/changed on another device/);
  assert.equal(data().settings.homeAnnualChart,false);assert.equal(readsREST,2);assert.equal(commitsREST,3);
  assert.equal(repo.pendingSave(),null);
  // A true invalid request will not provoke a re-read or retry.
  failREST="invalid";
  await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.settings.homeRollingChart=true}),e=>e.message.includes("TTC-SAVE-001")&&!e.message.includes("private server"));
  assert.equal(readsREST,2);assert.equal(commitsREST,4);
  failREST="";repo.close();
  // Reopen and confirm the ordinary save path still uses one commit, zero
  // extra reads; old pending journals with quoted masks still reconcile.
  repo=await openLiveLibrary({auth,allowed:id=>id===user.uid,files,read,commit:commitFirestore,readAffected:readAffectedDocuments});
  await repo.edit(repo.snapshot().revision,d=>{d.settings.homeRollingChart=true});
  assert.equal(readsREST,2);assert.equal(commitsREST,5);
  const legacy={update:{name:prefs,fields:{homeRollingChart:{booleanValue:true}}},updateMask:{fieldPaths:["`homeRollingChart`"]},currentDocument:{updateTime:time()}};
  assert.equal(receiptState([legacy],docs),"applied");repo.close();
  const purposes=[];
  repo=await openLiveLibrary({auth,allowed:id=>id===user.uid,files,read,commit:commitFirestore,readAffected:readAffectedDocuments,checkAccess:async purpose=>{purposes.push(purpose)}});
  failREST="denied";const beforeDenial=clone(data());const priorCommits=commitsREST,priorReads=readsREST;
  await assert.rejects(repo.edit(repo.snapshot().revision,d=>{d.books[0].title="Never committed"}),e=>e.accessDenied===true&&!e.message.includes("private server"));
  assert.deepEqual(purposes,["own-write","denied"]);assert.equal(commitsREST,priorCommits+1);assert.equal(readsREST,priorReads);
  assert.deepEqual(data(),beforeDenial);assert.equal(repo.pendingSave(),null);
  failREST="";repo.close();
  console.log("PASS definitive server denial: one rejected commit, authoritative recheck, no automatic retry, no cross-account or unconfirmed mutation");
  console.log("PASS REST HTTP 400 FAILED_PRECONDITION targeted safe rebase, same-field conflict protection, canonical INVALID_ARGUMENT, no success-path extra reads and old quoted-mask compatibility");
 }finally{global.fetch=priorFetch;repo?.close()}

 // Build 120 crash regression: large personal libraries with embedded legacy
 // photos must not be stringified wholesale in the Hermes JS save path.
 {
  const {readSnapshot,readSnapshotPreference,writeSnapshot,PART_SIZE}=require("./snapshotStorage");
  const id="cover-stress",account={...user,uid:id},accountAuth={currentUser:account},base=rootFor(id);
  const photo="data:image/jpeg;base64,"+"A".repeat(95000),stressDocs=new Map();
  for(let i=0;i<991;i++){
   const name=base+"/books/b"+i;
   stressDocs.set(name,{name,updateTime:time(),fields:{title:{stringValue:"Book "+i},author:{stringValue:"An author name"},notes:{stringValue:"private notes "+i},cover:{stringValue:i<300?photo:""},isbn:{stringValue:"9781234567890"},owned:{booleanValue:true},wishlist:{booleanValue:false},tbr:{booleanValue:true},format:{stringValue:"Paperback"},status:{stringValue:"Not Started"},pages:{integerValue:"325"},currentPage:{integerValue:"0"},added:{stringValue:"2026-01-01"},publisher:{stringValue:"A book publisher"},genre:{stringValue:"Historical fiction"},published:{stringValue:"2025-01-01"},rating:{integerValue:"0"},signed:{booleanValue:false},firstEdition:{booleanValue:false},shelf:{stringValue:"Bookshelf A"}}});
  }
  const prefName=base+"/preferences/library";stressDocs.set(prefName,{name:prefName,updateTime:time(),fields:{theme:{stringValue:"Lavender"}}});
  const snapshots=new Map(),writes=[],diskReads=[],key="ttc-live-v1-"+id+"-snapshot";let failure=false,stressCommits=0,stressReads=0;
  const disk={read:async k=>{diskReads.push(k);return snapshots.get(k)??null},write:async(k,v)=>{if(failure&&k===key)throw Error("interrupted manifest");writes.push(k);snapshots.set(k,v)}};
  const oldRecord={schema:1,uid:id,count:991,cursor:null,documents:[...stressDocs.values()]};
  // Legacy installation data is read without rewriting it as one huge string.
  snapshots.set(key,JSON.stringify(oldRecord));
  const legacy=await readSnapshot(disk,key,id);assert.equal(legacy.record.documents.length,992);assert.equal(legacy.manifest,null);
  assert.equal((await readSnapshotPreference(disk,key,id)).name,prefName);
  const originalStringify=JSON.stringify;
  JSON.stringify=function(value,...args){
   assert(!(value?.books?.length>PART_SIZE),"entire library must not be serialized");
   assert(!(value?.documents?.length>PART_SIZE),"entire snapshot must not be serialized");
   const result=originalStringify(value,...args);
   assert(!result||result.length<1200000,"serialization buffer exceeded stress-test bound");
   return result;
  };
  const stressOpen=cacheOnly=>openLiveLibrary({auth:accountAuth,allowed:uid=>uid===id,files:disk,cacheOnly,
   read:async()=>{stressReads++;return {data:{books:[...stressDocs.values()].filter(d=>d.name.includes("/books/")).map(d=>({...fields(d.fields),id:d.name.split("/").at(-1)})),settings:{theme:"Lavender"},alerts:{},years:{}},documents:new Map(stressDocs)}},
   commit:async(u,changes)=>{assert.equal(changes.length,1);assert.deepEqual(changes[0].updateMask.fieldPaths,["cover"]);stressCommits++;const result=[{updateTime:time()}];applyReceipt(stressDocs,changes,result);return result}});
  let large;
  try{
   large=await stressOpen(false);assert.equal(large.snapshot().books.length,991);
   assert.equal(JSON.parse(snapshots.get(key)).schema,2);
   assert.equal((await readSnapshotPreference(disk,key,id)).name,prefName);
   for(let i=300;i<330;i++){
    writes.length=0;
    const revised=await large.edit(large.snapshot().revision,d=>{d.books.find(b=>b.id==="b"+i).cover="https://covers.openlibrary.org/b/id/"+i+"-L.jpg?default=false"});
    assert.equal(revised.books.length,991);assert.equal(revised.books[0].cover,photo);
    assert.equal(revised.books[i].notes,"private notes "+i);
    assert.equal(writes.filter(k=>k.startsWith(key+"-part-")).length,1,"one changed part per approval");
   }
   assert.equal(stressCommits,30);assert.equal(stressReads,1);
   large.close();const cloudBeforeCache=stressReads;diskReads.length=0;large=await stressOpen(true);
   assert.equal(large.isCompactStartup(),true);
   assert.equal(diskReads.filter(k=>k.startsWith(key+"-part-")).length,0,"first snapshot must not read any photo-heavy parts");
   assert.equal(stressReads,cloudBeforeCache,"displaying the validated local cache must not read the cloud");
   assert.equal(large.snapshot().books.length,991);
   assert.equal(large.snapshot().books.filter(b=>b.cover.startsWith("https://covers.openlibrary.org/")).length,30);
   assert.equal(stressReads,cloudBeforeCache,"the first cached snapshot is independent of cloud reconciliation");
   assert.equal(large.snapshot().books[0].cover,"","inline photos are deferred");
   await assert.rejects(large.edit(large.snapshot().revision,()=>{}),/Reconnect/);
   const hydrated=await large.hydrateStartup();assert.equal(hydrated.books[0].cover,photo);assert.equal(large.isCompactStartup(),false);
   assert(diskReads.some(k=>k.startsWith(key+"-part-")),"raw parts load only after the preview");
   assert.equal(stressReads,cloudBeforeCache,"full local hydration adds no cloud reads");
   await large.syncStartup();assert.equal(stressReads,cloudBeforeCache+1,"the explicitly scheduled background sync performs the cloud read");
   large.close();large=null;
   // Reject corrupt, stale and wrong-account indices without displaying them.
   const {readLaunchIndex,keyFor}=require("./launchIndex"),indexKey=keyFor(key),validIndex=snapshots.get(indexKey),validManifest=snapshots.get(key);
   assert(validIndex);
   snapshots.set(indexKey,JSON.stringify({...JSON.parse(validIndex),uid:"other"}));
   assert.equal(await readLaunchIndex(disk,key,id),null);
   snapshots.set(indexKey,validIndex);snapshots.set(key,JSON.stringify({...JSON.parse(validManifest),preferencePart:-1}));
   assert.equal(await readLaunchIndex(disk,key,id),null);
   snapshots.set(key,validManifest);snapshots.set(indexKey,"bad json");
   assert.equal(await readLaunchIndex(disk,key,id),null);
   snapshots.set(indexKey,validIndex);assert(await readLaunchIndex(disk,key,id));
   // Interruption while writing a new part must not expose half-written data.
   const prior=await readSnapshot(disk,key,id),changedDocs=prior.record.documents.slice();
   changedDocs[1]={...changedDocs[1],updateTime:time(),fields:{...changedDocs[1].fields,title:{stringValue:"changed"}}};
   failure=true;await assert.rejects(writeSnapshot(disk,key,{...prior.record,documents:changedDocs},prior.record,prior.manifest),/interrupted manifest/);
   const recovered=await readSnapshot(disk,key,id);assert.equal(recovered.record.documents[1].fields.title.stringValue,"Book 1");
   failure=false;await writeSnapshot(disk,key,{...prior.record,documents:changedDocs},prior.record,prior.manifest);
   assert.equal((await readSnapshot(disk,key,id)).record.documents[1].fields.title.stringValue,"changed");
   console.log("PASS large-library photo save regression: 991 books, 300 embedded photos, 30 individual cover saves, bounded serialization, one changed cache part, legacy migration and interrupted manifest recovery");
   console.log("PASS Build 127 fast local startup: 991 books render before any raw part or cloud read, photos hydrate without Firestore reads, edits remain fenced, invalid and stale launch indices rejected");
  }finally{JSON.stringify=originalStringify;large?.close()}
 }

 // Configuration must not build production app with private package or stale version.
 const cfg=require("../app.json").expo,config=require("../app.config");
 const prev={...process.env};
 Object.assign(process.env,{EXPO_PUBLIC_TTC_RELEASE_CHANNEL:"beta",TTC_RELEASE_PLATFORM:"android"});
 assert.throws(()=>config({config:cfg}),/Verify the installed beta/);
 Object.assign(process.env,{TTC_ANDROID_APPLICATION_ID:"com.thethousandthchapter.app",TTC_ANDROID_VERSION_CODE:"500",TTC_PREVIOUS_ANDROID_VERSION_CODE:"500"});assert.throws(()=>config({config:cfg}));
 process.env.TTC_ANDROID_VERSION_CODE="501";assert.equal(config({config:cfg}).android.package,"com.thethousandthchapter.app");
 process.env.TTC_RELEASE_PLATFORM="ios";assert.throws(()=>config({config:cfg}),/Verify the existing TestFlight/);
 for(const k of Object.keys(process.env))if(!(k in prev))delete process.env[k];Object.assign(process.env,prev);
 assert.equal(config({config:cfg}).android.package,"com.saltforkdigital.ttc.preview57");
 console.log("PASS release configuration requires existing package IDs and forward-only version counters");
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const {userError}=require("./userError");
 const unsafe=[
   "Calling the 'renderAsync' function has failed → Caused by: File 'https://covers.openlibrary.org/b/id/8503012-L.jpg' is not readable",
   "FirebaseError: projects/example/databases/(default)/documents/users/privateId",
   "Authorization: Bearer secretToken",
   "user@example.invalid",
   "unexpected opaque private account value",
   "Invalid argument: /var/mobile/Containers/Data/Application/private/photo.jpg",
 ];
 for(const message of unsafe){
  assert.equal(userError(Error(message),"The photo could not be loaded. Please try again.","TTC-PHOTO-001"),"The photo could not be loaded. Please try again. Reference: TTC-PHOTO-001.");
 }
 assert.equal(userError(Error("Choose a format.")),"Choose a format.");
 assert.equal(userError(null),"Something went wrong. Please try again. Reference: TTC-ERR-001.");
 console.log("PASS user-facing errors allow only reviewed messages; unknown provider/native errors, URLs, private paths, identifiers and tokens replaced with safe references");
}



