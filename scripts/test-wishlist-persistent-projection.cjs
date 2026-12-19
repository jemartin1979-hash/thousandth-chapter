'use strict';
const assert=require('node:assert/strict');
const modulePath=require.resolve('../functions-push/discovery');
const {discoveryAlerts}=require(modulePath);
const {projectionRef,validProjection}=require("../functions-push/wishlist-projection");
const map=new Map();let time=Date.UTC(2026,11,18,13),wishlistQueries=0,inventoryQueries=0,revisionReads=0,failRevision=false,createCollision=false;
const saved=[];
const versions=()=>[...map.entries()].filter(([p])=>p.startsWith('wishlistDiscoveryVersionsV1/'));
const snapshot=p=>({ref:doc(p),id:p.split('/').at(-1),exists:map.has(p),data:()=>map.get(p)});
const doc=p=>({path:p,id:p.split('/').at(-1),async get(){
 if(p.startsWith('wishlistDiscoveryVersionsV1/')){
  revisionReads++;
  if(failRevision){failRevision=false;throw Error('temporary marker failure')}
 }
 return snapshot(p);
},async set(d){map.set(p,d)},async create(d){
 if(createCollision&&p.startsWith('wishlistDiscoveryVersionsV1/')){
  createCollision=false;map.set(p,{version:'00000000-1111-2222-3333-444444444444'});
 }
 if(map.has(p))throw Object.assign(Error('already exists'),{code:6});
 map.set(p,d);
},async delete(){map.delete(p)}});
const set=(ref,d)=>map.set(ref.path,d);
const collection=prefix=>({doc:id=>doc(prefix+'/'+id),where(k,op,v){this.test=row=>op==='=='?row[k]===v:row[k]<=v;return this},select(...fields){this.fields=fields;return this},limit(n){this.cap=n;return this},async get(){
 if(prefix.startsWith('users/')&&this.fields?.join(',')==='title,author,isbn')wishlistQueries++;
 if(prefix.startsWith('users/')&&this.fields?.includes('owned'))inventoryQueries++;
 return {docs:[...map.keys()].filter(p=>p.slice(0,p.lastIndexOf('/'))===prefix&&(!this.test||this.test(map.get(p)))).slice(0,this.cap).map(snapshot)};
}});
const db={doc,collection,getAll:async(...refs)=>{refs.pop();return Promise.all(refs.map(r=>r.get()))},runTransaction:async cb=>cb({get:r=>r.get(),set,delete:r=>r.delete()}),batch:()=>({set,commit:async()=>{}})};
const common={db,project:()=> 'thousandth-chapter-dev',now:()=>time,deliverAlert:async d=>saved.push(d),cacheDeltas:true,persistDeltas:true};
const A=discoveryAlerts(common);
delete require.cache[modulePath];
const B=require(modulePath).discoveryAlerts(common); // distinct warm instance, same authoritative markers
const link={ownerUid:'o',guestUid:'g',status:'accepted',acceptedAt:time-1,collections:['owned']};
for(const uid of ['o','g'])map.set('approvedUsers/'+uid,{enabled:true});
map.set('libraryConnectionsV1/og',link);
const makeWish=title=>({title,author:'Fixture',wishlist:true});
const makeOwned=title=>({title,author:'Fixture',owned:true});
function change(uid,id,after,apply=true){
 const p='users/'+uid+'/books/'+id,before=map.get(p);
 if(apply){if(after===undefined)map.delete(p);else map.set(p,after)}
 return {params:{uid,bookId:id},data:{before:{data:()=>before},after:{data:()=>after}}};
}
const owner=async(id,title,service=A)=>service.bookEvent(change('o',id,makeOwned(title)));
const wish=async(id,title,service=B)=>service.bookEvent(change('g',id,makeWish(title)));
const count=()=>saved.length;
const indexPath=projectionRef(db,'g').path;
function cold(){
 delete require.cache[modulePath];
 return require(modulePath).discoveryAlerts(common);
}
(async()=>{
 map.set('users/g/books/w1',makeWish('Alpha'));
 // A title discrepancy still matches by normalized ISBN, and the receipt key
 // must be exactly the same as the legacy version (including ISBN-10 -> 13).
 map.set('users/g/books/w2',{...makeWish('Different title'),isbn:'0306406152'});
 map.set('users/g/books/w3',makeWish('Gamma'));
 await owner('one','Alpha',cold());assert.equal(count(),1);assert.equal(wishlistQueries,1);
 const projection=map.get(indexPath);assert(projection);assert(validProjection(projection,versions()[0][1].version,time));
 assert(!/Alpha|Different title|Fixture|0306406152|9780306406157/.test(JSON.stringify(projection)));
 assert.equal(projection.rows.length,3);
 const reads=wishlistQueries;
 await cold().bookEvent(change('o','two',{...makeOwned('Owner title'),isbn:'9780306406157'}));
 assert.equal(count(),2);assert.equal(wishlistQueries,reads,'real persistent lookup after process replacement');
 await owner('three','Gamma',cold());assert.equal(count(),3);assert.equal(wishlistQueries,reads);
 await owner('repeat','Alpha',cold());assert.equal(count(),3,'legacy receipt survives cold-index activation');
 // Delete after projection and BEFORE its trigger. Current guest data wins.
 const deferredDelete=change('g','w3',undefined);
 await owner('deleted','Gamma',cold());assert.equal(count(),3);
 await cold().bookEvent(deferredDelete);
 await owner("reseed","No match",cold());
 // Add before guest trigger: cache can be stale briefly, but baseline on the
 // delayed guest event must find and notify from the actual owner inventory.
 const deferredAdd=change('g','w4',makeWish('Delta'));
 await owner('four','Delta',cold());assert.equal(count(),3);
 await cold().bookEvent(deferredAdd);assert.equal(count(),4);
 // Baseline seeding means another cold runtime can match without full scan.
 const qAfterBaseline=wishlistQueries;await owner('unmatched','Not a wish',cold());
 assert.equal(wishlistQueries,qAfterBaseline);
 // Malformed projection, failed marker and a missing revision all fail safe.
 const good=map.get(indexPath);map.set(indexPath,{...good,count:999});
 await owner('corrupt','Not a wish',cold());assert.equal(wishlistQueries,qAfterBaseline+1);
 failRevision=true;await owner('failed-marker','Not a wish',cold());assert.equal(wishlistQueries,qAfterBaseline+2);
 map.delete(versions()[0][0]);await owner('missing-marker','Not a wish',cold());
 assert.equal(wishlistQueries,qAfterBaseline+3);
 // Permissions still control the backend; the recipient's book details never
 // leave the server and disabled/deleting accounts cannot receive or rebuild.
 map.set('approvedUsers/g',{enabled:false,deleting:true});map.delete(indexPath);
 const qBeforeRevoke=wishlistQueries;
 await owner('revoked','Alpha',cold());assert(!map.has(indexPath));assert.equal(wishlistQueries,qBeforeRevoke);
 map.set('approvedUsers/g',{enabled:true});map.set('libraryConnectionsV1/og',{...link,status:'revoked'});
 await owner('revoked-connection','Alpha',cold());assert(!map.has(indexPath));assert.equal(count(),4);
 map.set('libraryConnectionsV1/og',link);
 // Oversized lists fall back and never publish an incomplete projection.
 for(let i=0;i<1001;i++)map.set('users/g/books/large'+i,makeWish('Large '+i));
 await cold().bookEvent(change('g','extra',makeWish('Large extra')));
 await owner('large','No match',cold());assert(!map.has(indexPath));
 // Opt-out baseline, edit, and stale rows must not announce a deleted wish.
 map.set('users/g/preferences/notifications',{wishlistMatch:false});
 await cold().bookEvent(change('g','w4',undefined));
 await owner('optout','Delta',cold());assert.equal(count(),4);
 console.log('PASS cold process replacement, hashed own-only index, ISBN normalization, legacy receipts, delayed events, deletion and revocation, invalid/missing markers, oversize fallback and account removal',JSON.stringify({wishlistQueries,notifications:count()}));
})().catch(e=>{console.error(e);process.exitCode=1});
