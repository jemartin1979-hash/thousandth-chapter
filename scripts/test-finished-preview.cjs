const assert=require('node:assert/strict');
const {finishedPreview,invalidateFinishedPreview}=require('../functions-push/finished-preview');
const {selectHomeSharedBooks}=require('../functions-push/connections');
const {sharedBookChanged}=require('../functions-push/shared-changes');
const shared={owned:true,title:'Test',format:'Paperback',readings:[{finished:'2026-12-17'}],updatedAt:'2026-12-17'};
assert.equal(sharedBookChanged(shared,{...shared,notes:'private',currentPage:50,signaturePhoto:'private'}),false);
assert.equal(sharedBookChanged(shared,{...shared,readings:[{finished:'2026-12-17',daily:{'2026-12-16':{progress:10}}}]}),false);
for(const changed of [{title:'Different'},{updatedAt:'2026-12-19'},{cover:'https://example.com/a.jpg'},{status:'Reading'},{lendable:true},{borrowed:true},{owned:false},{readings:[{finished:'2026-12-19'}]}])assert.equal(sharedBookChanged(shared,{...shared,...changed}),true);
assert.equal(sharedBookChanged(shared,null),true);
// A legacy book with no explicit Updated value uses document updateTime.
const legacy={...shared};delete legacy.updatedAt;
assert.equal(sharedBookChanged(legacy,{...legacy,notes:'private'}),true);
const tied=[{id:'Z',data:()=>({readings:[{finished:'2026-12-17'}]})},{id:'a',data:()=>({readings:[{finished:'2026-12-17'}]})}];
assert.deepEqual(require('../functions-push/finished-preview').rank(tied).map(x=>x.id),['Z','a']);

const uid='reader',sourcePath='users/'+uid+'/books',feedPath='users/'+uid+'/bookChangesV1';
const projectionPath=feedPath+'/_server/projections/finishedPreviewV2';
const values=new Map();
const stamp=Date.parse('2026-12-19T00:00:00Z');
for(let i=0;i<864;i++){
 const day=String(i%28+1).padStart(2,'0');
 values.set(sourcePath+'/'+String(i).padStart(4,'0'),{title:'Book '+i,readings:[{finished:'2026-11-'+day,note:'private'}],notes:'private'});
}
values.set(feedPath+'/latest',{token:'first',changedAt:{seconds:1,nanoseconds:0}});
let reads=0,writes=0;
const snapshot=(path,id)=>({id,exists:values.has(path),data:()=>values.get(path)});
function doc(path){return {path,set:async data=>{writes++;values.set(path,data)}}}
function collection(path){return {path,doc:id=>doc(path+'/'+id),orderBy(){return this},limit(n){return {path,n,query:true}}}}
const db={collection,doc};
const tx={
 get:async r=>{
  if(r.query){
   const rows=[...values].filter(([p])=>p.startsWith(r.path+'/')&&p.slice(r.path.length+1).split('/').length===1)
    .sort(([a],[b])=>a.localeCompare(b)).slice(0,r.n);
   reads+=Math.max(1,rows.length);
   return {docs:rows.map(([p])=>snapshot(p,p.split('/').at(-1)))};
  }
  reads++;return snapshot(r.path,r.path.split('/').at(-1));
 },
 set(r,data){writes++;values.set(r.path,data)}
};
async function fetch(now=stamp){reads=0;writes=0;const p=await finishedPreview({db,tx,uid,source:collection(sourcePath),now});p.persist?.();return {p,reads,writes};}
(async()=>{
 const first=await fetch();
 assert.equal(first.p.cacheHit,false);
 assert.equal(first.reads,865);assert.equal(first.writes,1);
 const warm=await fetch(stamp+1);
 assert.equal(warm.p.cacheHit,true);assert.equal(warm.reads,22);assert.equal(warm.writes,0);
 const old=selectHomeSharedBooks([...values].filter(([p])=>p.startsWith(sourcePath+'/')).map(([,b])=>b),'finished',20);
 assert.deepEqual(selectHomeSharedBooks(warm.p.rows,'finished',20),old);
 assert.equal(JSON.stringify(values.get(projectionPath)).includes('private'),false);
 assert.equal(JSON.stringify(values.get(projectionPath)).includes('Book '),false);
 // Deleting a selected book before its marker arrives cannot return stale content.
 const removed=values.get(projectionPath).ids[0].id;values.delete(sourcePath+'/'+removed);
 const repaired=await fetch(stamp+2);assert.equal(repaired.p.cacheHit,false);assert(!repaired.p.rows.some(b=>b.title===('Book '+Number(removed))));
 // Notes/cover/progress edits do not invalidate the finished-date ranking.
 const sample=values.get(sourcePath+'/0001');
 const event=(before,after)=>({params:{uid},data:{before:{data:()=>before},after:{data:()=>after}}});
 assert.equal(await invalidateFinishedPreview(db,event(sample,{...sample,notes:'edited',currentPage:45})),false);
 assert.equal((await fetch(stamp+3)).p.cacheHit,true);
 // A newly finished book outside the cached IDs changes ranking and invalidates.
 const changedBook={...sample,readings:[{finished:'2026-12-19'}]};
 values.set(sourcePath+'/0001',changedBook);
 assert.equal(await invalidateFinishedPreview(db,event(sample,changedBook)),true);
 const changed=await fetch(stamp+4);assert.equal(changed.p.cacheHit,false);
 assert.equal(changed.p.rows[0].title,changedBook.title);
 assert.equal((await fetch(stamp+5)).p.cacheHit,true);
 assert.equal((await fetch(stamp+6*60*60*1000+6)).p.cacheHit,false);
 // Prior full query used 864 document reads per unchanged preview. Includes
 // new projection reads but not unchanged live authorization overhead.
 const baseline=20*864,optimized=865+19*22;
 assert(optimized<baseline*.10);
 console.log(JSON.stringify({scenario:'20 unchanged recently-read previews, 864 books',baseline,optimized,reductionPercent:Math.round(100*(1-optimized/baseline)),cold:865,warm:22,includesAuthorization:false}));
})().catch(e=>{console.error(e);process.exitCode=1});
