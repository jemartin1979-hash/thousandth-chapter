const assert=require("node:assert/strict");
const path=require("node:path");
const current=require(process.env.TTC_SHARED_TEST_DIR?path.join(process.env.TTC_SHARED_TEST_DIR,"shared-changes.js"):"./shared-changes");
const {sharedEvents}=current,guestVisibleChange=current.sharedBookChanged||current.guestVisibleChange;
(async()=>{
 let linkReads=0,writes=0,batches=0;
 const links=Array.from({length:8},(_,i)=>({id:String(i),updateTime:{seconds:1,nanoseconds:i},data:()=>({status:"accepted",guestUid:"guest"+i,collections:["owned","readingStatus","readHistory"]})}));
 const store={batch:()=>({set(){writes++},async commit(){batches++}}),collection:path=>({doc:id=>({path,id})}),doc:path=>({path})};
 const event=(before,after)=>({params:{uid:"owner",bookId:"book"},data:{before:{data:()=>before},after:{data:()=>after}}});
 const service=sharedEvents({db:()=>store,serverTimestamp:()=>123});
 const read=async()=>{linkReads++;return {docs:links}};
 const original={title:"Fixture",owned:true,author:"Author",status:"Reading",position:10,notes:"private",rating:3,updatedAt:"yesterday",readings:[{finished:"2026-01-01"}]};
 for(let i=0;i<25;i++)await service.book(event(original,{...original,position:i,notes:String(i),updatedAt:String(i)}),read);
 assert.deepEqual([linkReads,writes,batches],[0,0,0]);
 const {updatedAt,...withoutUpdated}=original;
 await service.book(event(withoutUpdated,{...withoutUpdated,position:1,notes:"private"}),read);
 assert.deepEqual([linkReads,writes,batches],[0,0,0]);
 for(const change of [{cover:"https://example.com/a.jpg"},{rating:4},{owned:false},{status:"Finished"},{readings:[{finished:"2026-02-01"}]},{title:"Changed"},{lendable:true}]){
  assert(guestVisibleChange(original,{...original,...change}));
  await service.book(event(original,{...original,...change}),read);
 }
 assert.deepEqual([linkReads,writes,batches],[7,112,7]);
 await service.book(event(undefined,original),read);
 await service.book(event(original,undefined),read);
 assert.deepEqual([linkReads,writes,batches],[9,144,9]);
 console.log("PASS eight recipients: private-only edits cause zero shared grant reads/marks; actual shared changes, addition and deletion still invalidate all eligible grants.");
})().catch(e=>{console.error(e);process.exitCode=1});
