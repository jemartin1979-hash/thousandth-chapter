const assert=require("node:assert/strict");
const {readCloudSnapshot}=require("./review");
const {openLiveLibrary}=require("./liveLibrary");
const user={uid:"cache-test",emailVerified:true,getIdToken:async()=>"test"},auth={currentUser:user};
const root="projects/thousandth-chapter-dev/databases/(default)/documents/users/"+user.uid;
const at="2026-12-15T09:00:00.123456789Z",grant={version:1,epoch:"active",seconds:Math.floor(Date.parse(at)/1000),nanoseconds:123456789};
const doc=(path,fields)=>({name:root+"/"+path,updateTime:at,fields});
const books=Array.from({length:635},(_,i)=>doc("books/book-"+i,{title:{stringValue:"Book "+i}}));
const settings=doc("preferences/library",{theme:{stringValue:"Classic"}});
const year=doc("readingYears/2025",{year:{integerValue:"2025"},parts:{integerValue:"1"},revision:{stringValue:"r1"},state:{stringValue:"locked"}});
const page=doc("readingYears/2025/pages/0",{revision:{stringValue:"r1"},rows:{arrayValue:{values:[]}}});
let recovered=false,cap=250,sizes=[];
let requests=0,full=0,partReads=0,markerQueries=0,changedReads=0,feedGrant=grant,changes=false,feedStatus=200,batchStatus=200;
const response=(value,status=200)=>({ok:status===200,status,json:async()=>value});
global.fetch=async(url,options)=>{
 requests++;const loc=url.split("/v1/")[1];
 if(loc.endsWith(":runQuery")){markerQueries++;if(feedStatus!==200)return response({},feedStatus);return response(changes?[{document:doc("bookChangesV1/book-4",{token:{stringValue:"changed"},changedAt:{timestampValue:at}}),readTime:at}]:[{readTime:at}])}
 if(loc.endsWith(":batchGet")){changedReads++;if(batchStatus!==200)return response({},batchStatus);assert.deepEqual(JSON.parse(options.body).documents,[books[4].name]);return response([{found:{...books[4],fields:{title:{stringValue:"Updated"},...(recovered?{cover:{stringValue:"approved"}}:{})}},readTime:at}])}
 if(loc.startsWith(root+"/books?")){full++;const u=new URL(url),offset=Number(u.searchParams.get("pageToken")||0),size=Number(u.searchParams.get("pageSize")),take=Math.min(size,cap),items=books.slice(offset,offset+take);sizes.push(size);return response({documents:items,...(offset+take<books.length?{nextPageToken:String(offset+take)}:{})})}
 if(loc===root+"/preferences/library")return response(settings);
 if(loc===root+"/preferences/notifications")return response({},404);
 if(loc.startsWith(root+"/readingYears?"))return response({documents:[year]});
 if(loc===page.name){partReads++;return response(page)}
 throw Error("unexpected test request "+loc);
};
const records=new Map(),files={read:async k=>records.get(k)||null,write:async(k,v)=>records.set(k,v)};
const summaries=[],onDownload=Object.assign(e=>{summaries.push(e);return Promise.reject(Error("offline diagnostic"))},{build:"127"});
async function open(){return openLiveLibrary({auth,onDownload,allowed:id=>id===user.uid,files,getBookGrant:()=>feedGrant,read:readCloudSnapshot})}
(async()=>{
 let repo=await open();assert.equal(repo.snapshot().books.length,635);assert.equal(full,3);assert.equal(partReads,1);assert.equal(markerQueries,0);repo.close();
 repo=await open();assert.equal(full,3);assert.equal(partReads,1);assert.equal(markerQueries,1);assert.equal(changedReads,0);repo.close();
 assert.equal(summaries.length,1);
 assert.deepEqual({...summaries[0],durationMs:0},{reason:"noCache",priorBuild:"unknown",requests:3,pages:3,books:635,complete:true,durationMs:0});
 onDownload.build="128";
 repo=await open();repo.close();assert.equal(summaries.length,1);assert.equal(full,3,"upgrade reuses valid cache");
 // Preference reads are already fresh. Verify only pending book IDs alongside them.
 const mixedKey="ttc-live-v1-"+user.uid;
 for(const mixed of [false,true]){
  const writes=[{update:{name:settings.name,fields:settings.fields},updateMask:{fieldPaths:["theme"]},currentDocument:{updateTime:at}}];
  if(mixed)writes.push({update:{name:books[4].name,fields:{title:{stringValue:"Updated"}}},updateMask:{fieldPaths:["title"]},currentDocument:{updateTime:at}});
  records.set(mixedKey,JSON.stringify({uid:user.uid,local:{},pending:{at:1,local:{},writes}}));
  const previous=changedReads;repo=await open();assert.equal(repo.pendingSave(),null);repo.close();
  assert.equal(full,3,"preference recovery must not reread 635 books");
  assert.equal(changedReads,previous+Number(mixed));
 }
 changedReads=0;
 // A transient marker failure must not read the entire 635-book collection,
 // advance the cursor, or discard the last safe local snapshot.
 const saved=records.get("ttc-live-v1-cache-test-snapshot");
 for(const status of [429,503]){
  feedStatus=status;await assert.rejects(open(),e=>e.transient===true);
  assert.equal(full,3);assert.equal(records.get("ttc-live-v1-cache-test-snapshot"),saved);
 }
 // Broken streams can arrive with HTTP 200. Never convert these to scans.
 const normalFetch=global.fetch;
 for(const [path,body,denied] of [
  [":runQuery",()=>JSON.parse("["),false],
  [":runQuery",()=>[{error:{code:7,status:"PERMISSION_DENIED"}}],true],
  [":runQuery",()=>[{error:{code:14}}],false],
  [":batchGet",()=>[],false],
  [":batchGet",()=>[{readTime:at}],false]
 ]){
  feedStatus=200;changes=true;
  global.fetch=async(url,opts)=>url.endsWith(path)?{ok:true,status:200,json:body}:normalFetch(url,opts);
  try{await assert.rejects(open(),e=>denied?e.accessDenied===true:e.transient===true)}
  finally{global.fetch=normalFetch}
  assert.equal(full,3);assert.equal(records.get("ttc-live-v1-cache-test-snapshot"),saved);
 }
 console.log("PASS interrupted and denied streams preserve snapshot without full reads");
 // A denied feed cannot be bypassed with a full scan.
 for(const status of [401,403]){
  feedStatus=status;await assert.rejects(open(),e=>e.accessDenied===true);
  assert.equal(full,3);assert.equal(records.get("ttc-live-v1-cache-test-snapshot"),saved);
 }
 feedStatus=200;
 // Failure during a delta batch also leaves the checkpoint intact.
 changes=true;batchStatus=503;await assert.rejects(open(),e=>e.transient===true);
 assert.equal(full,3);assert.equal(records.get("ttc-live-v1-cache-test-snapshot"),saved);
 batchStatus=200;changedReads=0;
 repo=await open();assert.equal(full,3);assert.equal(partReads,1);assert.equal(changedReads,1);assert.equal(repo.snapshot().books.find(b=>b.id==="book-4").title,"Updated");repo.close();
 repo=await open();assert.equal(changedReads,1);
 // Library content navigation reads the confirmed in-memory snapshot.
 const beforeNavigation=requests;
 for(let i=0;i<20;i++)assert.equal(repo.snapshot().books.length,635);
 assert.equal(requests,beforeNavigation);repo.close();
 // A server-reported fence lookup failure must defer before fetching ANY
 // library content or metadata, preserving the exact account checkpoint.
 const checkpoint=records.get("ttc-live-v1-cache-test-snapshot");
 feedGrant={version:1,unavailable:true};const beforeUnavailable=requests;
 for(let i=0;i<3;i++)await assert.rejects(open(),e=>e.transient===true);
 assert.equal(requests,beforeUnavailable);assert.equal(full,3);
 assert.equal(records.get("ttc-live-v1-cache-test-snapshot"),checkpoint);
 // An interrupted single-book edit must be checked against Firestore
 // before its trigger creates a marker. Never trust the local receipt alone.
 feedGrant=grant;changes=false;
 const key="ttc-live-v1-"+user.uid;
 const receipt={uid:user.uid,local:{},pending:{at:1,local:{},writes:[{
  update:{name:books[4].name,fields:{cover:{stringValue:"approved"}}},
  updateMask:{fieldPaths:["cover"]},currentDocument:{updateTime:at}
 }]}};
 records.set(key,JSON.stringify(receipt));
 // The persisted snapshot has an old field. Only the batch response
 // can resolve it, even when no new change marker is present.
 const prior=changedReads;
 batchStatus=503;await assert.rejects(open(),e=>e.transient===true);
 assert.equal(full,3);assert.deepEqual(JSON.parse(records.get(key)),receipt);
 batchStatus=200;recovered=true;repo=await open();
 assert.equal(repo.snapshot().books.find(b=>b.id==="book-4").cover,"approved");
 assert.equal(repo.pendingSave(),null);assert.equal(full,3);
 assert.equal(changedReads,prior+2);repo.close();
 console.log("PASS interrupted book save verified by targeted read before trigger delivery, no full scan on retry");
 // Recovery must use a newly verified real epoch, not an invented fence.
 feedGrant=grant;repo=await open();assert.equal(full,3);assert.equal(changedReads,prior+2);repo.close();
 feedGrant={...grant,epoch:"new-generation"};repo=await open();assert.equal(full,6);repo.close();
 assert.equal(summaries.length,2);assert.equal(summaries[1].reason,"epochChanged");assert.equal(summaries[1].priorBuild,"128");
 // A legacy/disabled feed and a fresh installation still use an authorized
 // baseline, never treat the unavailable sentinel as a usable change grant.
 feedGrant=null;repo=await open();assert.equal(full,9);repo.close();
 records.clear();feedGrant={version:1,unavailable:true};repo=await open();
 assert.equal(repo.snapshot().books.length,635);assert.equal(full,12);repo.close();
 assert(sizes.every(n=>n===250));
 records.clear();sizes=[];cap=26;feedGrant=grant;
 repo=await open();assert.deepEqual(repo.snapshot().books.map(b=>b.id).sort(),books.map(d=>d.name.split("/").pop()).sort());repo.close();
 assert.equal(sizes[0],250);assert.equal(sizes[1],26);assert.equal(sizes.length,25);
 const pages=sizes.length;repo=await open();repo.close();assert.equal(sizes.length,pages);
 console.log("PASS mixed save recovery and short-page adaptation",sizes);
 assert.equal(summaries[2].reason,"noGrant");
 assert.equal(summaries.at(-1).pages,25);
 const realFetch=global.fetch;
 records.clear();let attempted=0;
 global.fetch=async(url,options)=>url.includes("books?")&&++attempted===2?response({},403):realFetch(url,options);
 try{await assert.rejects(open(),/403/)}finally{global.fetch=realFetch}
 assert.deepEqual({...summaries.at(-1),durationMs:0},{reason:"noCache",priorBuild:"unknown",complete:false,books:26,pages:1,requests:2,durationMs:0});
 console.log("PASS one summary per traversal, interrupted pages, failed telemetry, upgrade without rescan");
 console.log("PASS 20 unchanged local snapshots and 3 unavailable-grant warm restarts send zero content requests; legacy and fresh-install baselines retained");
 console.log("PASS integrated durable account snapshot survives restart, reuses unchanged archive page, applies one changed book, defers failed deltas, rejects denial without full scan, and safely reboots on feed epoch change");
})().catch(e=>{console.error(e);process.exitCode=1});
