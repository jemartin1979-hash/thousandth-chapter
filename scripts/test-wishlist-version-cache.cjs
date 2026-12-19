'use strict';
const assert=require('node:assert/strict');
const modulePath=require.resolve('../functions-push/discovery');
const {discoveryAlerts}=require(modulePath);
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
const common={db,project:()=> 'thousandth-chapter-dev',now:()=>time,deliverAlert:async d=>saved.push(d),cacheDeltas:true};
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
(async()=>{
 map.set('users/g/books/w1',makeWish('Alpha'));
 map.set('users/g/books/w2',makeWish('Beta'));
 createCollision=true; // another instance initializes the revision first
 await owner('one','Alpha');assert.equal(count(),1);assert.equal(wishlistQueries,1);
 assert.equal(versions().length,1);
 assert.match(versions()[0][0],/^wishlistDiscoveryVersionsV1\/[0-9a-f]{64}$/);
 assert.deepEqual(Object.keys(versions()[0][1]),['version'],'no book content or UID persisted');
 const original=versions()[0][1].version;
 await owner('two','Beta');assert.equal(count(),2);assert.equal(wishlistQueries,1,'warm delta does not reread wishlist');
 // Unchanged metadata cannot invalidate the cache.
 await B.bookEvent(change('g','w1',{...makeWish('Alpha'),notes:'private note'}));assert.equal(versions()[0][1].version,original);
 // Another instance changes the wishlist. Even though A still holds its old
 // projection, the fresh revision forces A to reload it.
 await wish('w3','Gamma');assert.notEqual(versions()[0][1].version,original);
 const qAfterWish=wishlistQueries;
 await owner('three','Gamma');assert.equal(count(),3);assert.equal(wishlistQueries,qAfterWish+1);
 // A guest write can exist before its trigger runs. A warm delta might not
 // find it yet, but the guest trigger's authoritative baseline must catch it.
 const deferred=change('g','w4',makeWish('Delta'));
 const beforeRace=count();await owner('four','Delta');assert.equal(count(),beforeRace);
 await B.bookEvent(deferred);assert.equal(count(),beforeRace+1,'delayed guest trigger baseline catches the owner delta');
 // Remove a wish while the old cache still contains it. A live match check
 // must deny notification, even before the invalidation trigger arrives.
 await wish('w5','Epsilon');await owner('warm','Unmatched');
 const deletion=change('g','w5',undefined);const beforeDelete=count();
 await owner('five','Epsilon');assert.equal(count(),beforeDelete,'deleted wish never sends');
 await B.bookEvent(deletion);const afterDelete=wishlistQueries;
 await owner('six','Unmatched 2');assert.equal(wishlistQueries,afterDelete+1,'deletion invalidates other instances');
 // Invalidating even while opted out ensures a later owner delta is correct.
 map.set('users/g/preferences/notifications',{wishlistMatch:false});
 const oldVersion=versions()[0][1].version;await wish('w6','Zeta');assert.notEqual(versions()[0][1].version,oldVersion);
 await owner('seven','Zeta');assert.equal(count(),beforeDelete);
 map.set('users/g/preferences/notifications',{wishlistMatch:true});
 await B.preferenceEvent({params:{uid:'g',preferenceId:'notifications'},data:{before:{data:()=>({wishlistMatch:false})},after:{data:()=>({wishlistMatch:true})}}});
 assert.equal(count(),beforeDelete+1,'opt-in baseline sees current wish and inventory');
 // A failed version read must not return a stale cache or lose a match.
 await wish('w7','Eta');const beforeFailure=count(),qBeforeFailure=wishlistQueries;
 failRevision=true;await owner('eight','Eta');assert.equal(count(),beforeFailure+1);assert.equal(wishlistQueries,qBeforeFailure+1);
 // Permission revocation takes effect at the unchanged live gate, irrespective
 // of a warm wishlist. Reinstatement runs an authoritative baseline.
 await wish('w8','Theta');const beforeRevoke=count(),qBeforeRevoke=wishlistQueries;
 map.set('approvedUsers/g',{enabled:false});await owner('nine','Theta');assert.equal(count(),beforeRevoke);assert.equal(wishlistQueries,qBeforeRevoke);
 map.set('approvedUsers/g',{enabled:true});
 map.set('libraryConnectionsV1/og',{...link,status:'revoked'});
 await owner('ten','Theta');assert.equal(count(),beforeRevoke);
 map.set('libraryConnectionsV1/og',link);
 // A missing marker cannot reuse an earlier version (e.g., marker cleanup).
 await owner('warm2','Unmatched 3');const qBeforeCleanup=wishlistQueries;
 map.delete(versions()[0][0]);await owner('warm3','Unmatched 4');
 assert.equal(wishlistQueries,qBeforeCleanup+1);
 // Cache expires lazily, never from a timer. Oversized wishlists never cache.
 const qBeforeExpiry=wishlistQueries;time+=6*60*60*1000+1;
 assert.equal(wishlistQueries,qBeforeExpiry);
 await owner('warm4','Unmatched 5');assert.equal(wishlistQueries,qBeforeExpiry+1);
 for(let i=0;i<1001;i++)map.set('users/g/books/large'+i,makeWish('Large '+i));
 await B.bookEvent(change('g','marker-trigger',makeWish('Large marker')));
 const qBeforeLarge=wishlistQueries;
 await owner('warm5','Unmatched 6');await owner('warm6','Unmatched 7');
 assert.equal(wishlistQueries,qBeforeLarge+2,'oversize projection falls back to full authoritative reads');
 console.log('PASS warm cache, separate instances, marker collision/cleanup, guest-before/after-owner races, deleted wishes, opt-out, live revocation, marker failure, TTL and bounded memory',JSON.stringify({wishlistQueries,inventoryQueries,revisionReads,notifications:count()}));
})().catch(e=>{console.error(e);process.exitCode=1});
