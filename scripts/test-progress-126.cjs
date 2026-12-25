const assert=require("node:assert/strict"),path=require("node:path");
const root=process.argv[2],mode=process.argv[3],mod=require(path.resolve(root,"shared-progress.js"));
const b={title:"Fixture",owned:true,status:"Reading",pages:1000,currentPage:435,rating:4,notes:"private",listeningMinutes:7,readings:[]};
const percent=mod.sharedProgressPercent;
assert.equal(percent(b),43);assert.equal(percent({...b,currentPage:439}),43);assert.equal(percent({...b,currentPage:440}),44);
for(const x of [{...b,status:"Finished"},{...b,currentPage:" "},{...b,pages:0},{...b,currentPage:-1}])assert.equal(percent(x),null);
assert.equal(percent({...b,format:"Audiobook",listeningMinutes:11,durationMinutes:25}),44);
assert.equal(percent({...b,format:"Audiobook",listeningMinutes:null,listeningPercent:25}),25);
async function test(){
 if(mode==="full"||mode==="preview"){
  const p=require(path.resolve(root,"connections.js"));
  const allowed=mode==="full"?p.projectBook(b,["owned","readingStatus"]):p.homeSharedProjection(b,"reading",true);
  const denied=mode==="full"?p.projectBook(b,["owned"]):p.homeSharedProjection(b,"owned",false);
  assert.equal(allowed.sharedReading,true);assert.equal(allowed.sharedProgressPercent,43);assert.equal(allowed.sharedOwnerRating,4);
  assert(!Object.hasOwn(denied,"sharedProgressPercent"));assert(!Object.hasOwn(denied,"sharedReading"));
  for(const r of [allowed,denied])for(const k of ["currentPage","listeningMinutes","listeningPercent","notes","readings","rating"])assert(!Object.hasOwn(r,k));
 }else if(mode==="trigger"){
  const {sharedEvents}=require(path.resolve(root,"shared-changes.js"));
  let reads=0,writes=0,batches=0;
  const links=Array.from({length:8},(_,i)=>({id:"link"+i,updateTime:{seconds:1,nanoseconds:i},data:()=>({status:"accepted",guestUid:"guest"+i,collections:i<4?["owned","readingStatus"]:["owned"]})}));
  const db={batch:()=>({set(){writes++},async commit(){batches++}}),collection:path=>({doc:id=>({path,id})}),doc:path=>({path})};
  const svc=sharedEvents({db:()=>db,serverTimestamp:()=>1});
  const edit=async after=>svc.book({params:{uid:"owner",bookId:"book"},data:{before:{data:()=>b},after:{data:()=>after}}},async()=>{reads++;return {docs:links}});
  await edit({...b,notes:"new",updatedAt:"today"});await edit({...b,currentPage:439});
  assert.deepEqual([reads,writes,batches],[0,0,0]);
  await edit({...b,currentPage:440});assert.deepEqual([reads,writes,batches],[1,8,1]);
  await edit({...b,rating:5});assert.deepEqual([reads,writes,batches],[2,24,2]);
 }
 console.log("PASS "+(mode||"progress")+" rounded authorized progress, private fields excluded, zero unchanged-position reads.");
}
test().catch(e=>{console.error(e);process.exitCode=1});
