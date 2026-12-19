const assert=require('node:assert/strict');
const {finishedPreview}=require('../functions-push/finished-preview');
const {selectHomeSharedBooks}=require('../functions-push/connections');
const uid='reader',sourcePath='users/'+uid+'/books',feedPath='users/'+uid+'/bookChangesV1';
const projectionPath=feedPath+'/_server/projections/finishedPreviewV1';
const values=new Map();
const stamp=Date.parse('2026-12-19T00:00:00Z');
for(let i=0;i<864;i++){
 const day=String(i%28+1).padStart(2,'0');
 values.set(sourcePath+'/'+String(i).padStart(4,'0'),{title:'Book '+i,readings:[{finished:'2026-11-'+day,note:'private'}],notes:'private'});
}
values.set(feedPath+'/latest',{token:'first',changedAt:{seconds:1,nanoseconds:0}});
let reads=0,writes=0;
const snapshot=(path,id)=>({id,exists:values.has(path),data:()=>values.get(path)});
function doc(path){return {path}}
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
 assert.equal(first.reads,866);assert.equal(first.writes,1);
 const warm=await fetch(stamp+1);
 assert.equal(warm.p.cacheHit,true);assert.equal(warm.reads,23);assert.equal(warm.writes,0);
 const old=selectHomeSharedBooks([...values].filter(([p])=>p.startsWith(sourcePath+'/')).map(([,b])=>b),'finished',20);
 assert.deepEqual(selectHomeSharedBooks(warm.p.rows,'finished',20),old);
 assert.equal(JSON.stringify(values.get(projectionPath)).includes('private'),false);
 assert.equal(JSON.stringify(values.get(projectionPath)).includes('Book '),false);
 // Deleting a selected book before its marker arrives cannot return stale content.
 const removed=values.get(projectionPath).ids[0].id;values.delete(sourcePath+'/'+removed);
 const repaired=await fetch(stamp+2);assert.equal(repaired.p.cacheHit,false);assert(!repaired.p.rows.some(b=>b.title===('Book '+Number(removed))));
 // New marker invalidates the stored projection.
 values.set(feedPath+'/latest',{token:'second',changedAt:{seconds:2,nanoseconds:0}});
 const changed=await fetch(stamp+3);assert.equal(changed.p.cacheHit,false);
 assert.equal((await fetch(stamp+4)).p.cacheHit,true);
 // No marker or stale cache never silently serves a saved result.
 assert.equal((await fetch(stamp+6*60*60*1000+5)).p.cacheHit,false);
 values.delete(feedPath+'/latest');assert.equal((await fetch(stamp+6*60*60*1000+6)).writes,0);
 // Prior full query used 864 document reads per unchanged preview. Includes
 // new feed/projection reads but not unchanged live authorization overhead.
 const baseline=20*864,optimized=866+19*23;
 assert(optimized<baseline*.10);
 console.log(JSON.stringify({scenario:'20 unchanged recently-read previews, 864 books',baseline,optimized,reductionPercent:Math.round(100*(1-optimized/baseline)),cold:866,warm:23,includesAuthorization:false}));
})().catch(e=>{console.error(e);process.exitCode=1});
