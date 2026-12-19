'use strict';
// Verification-only synthetic source-module replay. Never creates a Firebase
// client or contacts a notification provider. Run with two exact source trees.
const assert = require('node:assert/strict');
const path = require('node:path');
const {createHash} = require('node:crypto');
const roots = [process.argv[2] || 'prior', process.argv[3] || 'candidate'];
const stamp = Date.UTC(2026, 11, 19, 13);
const hash = s => createHash('sha256').update(s).digest('hex');
const emptyCounts = () => ({reads:0,writes:0,deletes:0,queries:0,linkQueries:0,sharedMarkerWrites:0,bookAdded:0,wishlistMatch:0});
function createFixture(label, candidate, owners, linked, size, wishes) {
  const root = path.resolve(label,'functions-push');
  const {pushService} = require(root+'/push');
  const {sharedEvents} = require(root+'/shared-changes');
  const {selectHomeSharedBooks} = require(root+'/connections');
  const finished = candidate ? require(root+'/finished-preview') : null;
  const values = new Map(); let metrics = emptyCounts(); let time=stamp;
  const snapshot = p => ({ref:doc(p),id:p.split('/').at(-1),exists:values.has(p),data:()=>values.get(p),updateTime:{seconds:1,nanoseconds:2}});
  const write=(ref,row)=>{metrics.writes++;if(ref.path.startsWith('sharedChangesV1/'))metrics.sharedMarkerWrites++;values.set(ref.path,row)};
  const remove=ref=>{metrics.deletes++;values.delete(ref.path)};
  function doc(p){return {path:p,id:p.split('/').at(-1),collection:k=>collection(p+'/'+k),get:async()=>{metrics.reads++;return snapshot(p)},set:async row=>write({path:p},row),delete:async()=>remove({path:p}),create:async row=>{if(values.has(p))throw Object.assign(Error('exists'),{code:6});write({path:p},row)}}}
  function collection(prefix){return {path:prefix,doc:id=>doc(prefix+'/'+id),where(k,op,v){this.filters??=[];this.filters.push(row=>op==='=='?row[k]===v:op==='<='?row[k]<=v:assert.fail('unexpected operator '+op));return this},select(){return this},limit(n){this.cap=n;return this},orderBy(){return this},async get(){
    const docs=[...values.entries()].filter(([p,r])=>p.slice(0,p.lastIndexOf('/'))===prefix&&(this.filters||[]).every(f=>f(r))).map(([p])=>p).sort().slice(0,this.cap??Infinity).map(snapshot);
    metrics.reads+=Math.max(docs.length,1);metrics.queries++;if(prefix==='libraryConnectionsV1')metrics.linkQueries++;return {docs,size:docs.length};
  }}}
  const db={doc,collection,getAll:async(...refs)=>Promise.all(refs.slice(0,-1).map(r=>r.get())),runTransaction:async fn=>{let wrote=false;return fn({get:r=>{assert(!wrote,'read after write');return r.get()},set:(r,v)=>{wrote=true;write(r,v)},delete:r=>{wrote=true;remove(r)}})},batch:()=>{const ops=[];return {set:(r,v)=>ops.push(()=>write(r,v)),commit:async()=>ops.forEach(f=>f())}}};
  const now=()=>time, project=()=> 'thousandth-chapter-dev'; // function gate only; db and messaging are in-memory mocks.
  const push=pushService({db,project,now,messaging:{send:async m=>{assert(['bookAdded','wishlistMatch'].includes(m.data.kind));metrics[m.data.kind]++;return 'fixture-provider-accepted'}}});
  const shared=sharedEvents({db:()=>db,serverTimestamp:()=>time});
  const coldDiscovery=()=>{const modulePath=require.resolve(root+'/discovery');delete require.cache[modulePath];return require(modulePath).discoveryAlerts({db,project,now,deliverAlert:push.deliverAlert,cacheDeltas:true,persistDeltas:true})};
  let discovery=coldDiscovery();
  for(let i=0;i<owners;i++){
    const owner='owner'+i,guest='guest'+i;
    values.set('approvedUsers/'+owner,{enabled:true});
    values.set('users/'+owner+'/preferences/library',{userProfile:{firstName:'Fixture',lastName:'Reader'}});
    for(let n=0;n<size;n++)values.set('users/'+owner+'/books/b'+String(n).padStart(4,'0'),{title:'Existing '+n,author:'Fixture',owned:true,added:'2026-11-01',readings:[{finished:'2026-11-'+String(n%28+1).padStart(2,'0')}]});
    if(i<linked){
      values.set('approvedUsers/'+guest,{enabled:true});
      values.set('libraryConnectionsV1/link'+i,{ownerUid:owner,guestUid:guest,status:'accepted',acceptedAt:stamp-1000,collections:['owned','readHistory']});
      values.set('users/'+guest+'/preferences/notifications',{bookAdded:true,wishlistMatch:true,email_bookAdded:false,email_wishlistMatch:false});
      const token='fixture-token-for-guest-'+i;
      values.set('pushDevicesV1/'+hash(token),{uid:guest,token,platform:'android',updatedAt:stamp,expiresAt:stamp+86400000});
      for(let n=0;n<wishes;n++)values.set('users/'+guest+'/books/w'+n,{title:'New '+n,author:'Fixture',wishlist:true});
    }
  }
  let eventNumber=0;
  async function change(owner,bookId,after){
    const uid='owner'+owner,k='users/'+uid+'/books/'+bookId,before=values.get(k);values.set(k,after);time++;
    const event={id:'event-'+(++eventNumber),params:{uid,bookId},data:{before:{exists:!!before,data:()=>before},after:{data:()=>after,updateTime:{toMillis:()=>time}}}};
    let links;const readLinks=()=>links??=db.collection('libraryConnectionsV1').where('ownerUid','==',uid).limit(200).get();
    await Promise.all([push.bookEvent(event,readLinks),discovery.bookEvent(event,readLinks),shared.book(event,readLinks),finished?.invalidateFinishedPreview(db,event)]);
  }
  async function preview(owner){
    const uid='owner'+owner,source=collection('users/'+uid+'/books');
    const books=await db.runTransaction(async tx=>{
      if(!candidate){const snap=await tx.get(source.limit(1001));return selectHomeSharedBooks(snap.docs.slice(0,1000).map(d=>d.data()),'finished',20).books}
      const result=await finished.finishedPreview({db,tx,uid,source,now:time});const picked=selectHomeSharedBooks(result.rows,'finished',20).books;result.persist?.();return picked;
    });
    return books.map(b=>[b.title,b.sharedLastRead]);
  }
  return {add:(owner,n)=>change(owner,'add'+n,{title:'New '+n,author:'Fixture',owned:true,added:'2026-12-19'}),edit:(owner,n,update)=>{const id='b'+String(n).padStart(4,'0');return change(owner,id,{...values.get('users/owner'+owner+'/books/'+id),...update})},preview,reset:()=>{metrics=emptyCounts()},counts:()=>({...metrics}),cold:()=>{discovery=coldDiscovery()}};
}
async function morning(label,candidate){
  const f=createFixture(label,candidate,1,1,864,100),previews=[];
  for(let i=0;i<35;i++)await f.add(0,i);
  const add=f.counts();f.reset();
  for(let i=0;i<40;i++){
    // Explicitly model both private-only and timestamp/visible edits; an edit
    // which changes Updated sort must NOT suppress the shared invalidation.
    const update=i<20?{notes:'private '+i}:i<30?{notes:'private '+i,updatedAt:'2026-12-19'}:{readings:[{finished:'2026-12-19'}]};
    await f.edit(0,i,update);
  }
  const edit=f.counts();f.reset();
  for(let i=0;i<20;i++)previews.push(await f.preview(0));
  const home=f.counts();
  return {add,edit,home,previews};
}
async function waves(label,candidate,owners,linked){
  const f=createFixture(label,candidate,owners,linked,204,100);
  await Promise.all(Array.from({length:owners},(_,i)=>f.add(i,0)));
  const cold=f.counts();f.reset();f.cold();
  await Promise.all(Array.from({length:owners},(_,i)=>f.add(i,1)));
  return {cold,warm:f.counts()};
}
(async()=>{
 const [old,next]=await Promise.all([morning(roots[0],false),morning(roots[1],true)]);
 assert.deepEqual(next.previews,old.previews,'changed reading-date ranking and stable preview results');
 assert.equal(old.add.bookAdded,35);assert.equal(old.add.wishlistMatch,35);assert.equal(next.add.bookAdded,35);assert.equal(next.add.wishlistMatch,35);
 assert.equal(old.edit.sharedMarkerWrites,40);assert.equal(next.edit.sharedMarkerWrites,20);
 assert.equal(next.edit.bookAdded+next.edit.wishlistMatch,0);
 delete old.previews;delete next.previews;
 console.log(JSON.stringify({scenario:'35 additions / 40 edits / 20 repeated finished previews (864 starting books, 100 wishes)',prior:old,candidate:next}));
 for(const [owners,linked] of [[20,0],[20,5],[20,20],[50,0],[50,50]]){
  const [prior,candidate]=await Promise.all([waves(roots[0],false,owners,linked),waves(roots[1],true,owners,linked)]);
  for(const side of [prior,candidate])for(const wave of [side.cold,side.warm]){assert.equal(wave.bookAdded,linked);assert.equal(wave.wishlistMatch,linked);}
  assert.deepEqual(prior,candidate,'add waves should preserve both cost and delivered fixture notifications');
  console.log(JSON.stringify({scenario:`${owners} concurrent owners, ${linked} connected`,prior,candidate}));
 }
 console.log('PASS targeted event/preview replay; not end-to-end Firestore cost, latency, index charges or authorization-rule billing.');
})().catch(e=>{console.error(e);process.exitCode=1});
