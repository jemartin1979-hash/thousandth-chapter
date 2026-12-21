'use strict';
// Isolated fake Firestore. No credentials, network, Firebase SDK or providers.
const assert=require('node:assert/strict');
const path=require('node:path');
const {createHash}=require('node:crypto');
const baselineRoot=process.argv[2]&&path.resolve(process.argv[2]);
const stamp=Date.UTC(2026,11,20,18);
const owner='fixture-owner',guest='fixture-guest',link='fixture-link';
const ownedPath='users/'+owner+'/books',wishPath='users/'+guest+'/books';
const projectionPath='users/'+owner+'/bookChangesV1/_server/projections/ownedDiscoveryV1';
function fixture(modulePath,size=864,enabled=true){
 const {discoveryAlerts}=require(modulePath);
 const values=new Map(),delivered=[],projectionWrites=[],stats={reads:0,writes:0,deletes:0,ownerQueryDocs:0,ownerQueries:0,wishQueryDocs:0,projectionReads:0};
 let time=stamp,hook=null;
 const clone=v=>v===undefined?v:structuredClone(v);
 function snap(p){const row=clone(values.get(p));return {id:p.split('/').at(-1),ref:doc(p),exists:row!==undefined,data:()=>clone(row)}}
 const read=p=>{stats.reads++;if(p===projectionPath)stats.projectionReads++;return snap(p)};
 const write=(p,d)=>{stats.writes++;values.set(p,clone(d));if(p===projectionPath)projectionWrites.push(clone(d))};
 const remove=p=>{stats.deletes++;values.delete(p)};
 function doc(p){return {path:p,id:p.split('/').at(-1),get:async()=>read(p),set:async v=>write(p,v),create:async v=>{if(values.has(p))throw Object.assign(Error('exists'),{code:6});write(p,v)},delete:async()=>remove(p)}}
 function collection(prefix){
  const filters=[];let limit=Infinity;
  return {doc:id=>doc(prefix+'/'+id),where(k,op,v){filters.push(d=>op==='=='?d[k]===v:d[k]<=v);return this},select(){return this},limit(n){limit=n;return this},async get(){
   const rows=[...values].filter(([k,d])=>k.slice(0,k.lastIndexOf('/'))===prefix&&filters.every(f=>f(d))).sort(([a],[b])=>a<b?-1:a>b?1:0).slice(0,limit).map(([k])=>snap(k));
   stats.reads+=Math.max(rows.length,1);
   if(prefix===ownedPath){stats.ownerQueries++;stats.ownerQueryDocs+=rows.length}
   if(prefix===wishPath)stats.wishQueryDocs+=rows.length;
   await hook?.({prefix,rows});
   return {docs:rows}
  }}
 }
 const db={doc,collection,getAll:async(...refs)=>Promise.all(refs.slice(0,-1).map(r=>r.get())),runTransaction:async fn=>{
  let writing=false;const ops=[];
  const result=await fn({get:r=>{assert(!writing,'read after transaction write');return r.get()},set:(r,v)=>{writing=true;ops.push(()=>write(r.path,v))},delete:r=>{writing=true;ops.push(()=>remove(r.path))}});
  ops.forEach(op=>op());return result
 },batch:()=>{const ops=[];return {set:(r,v)=>ops.push(()=>write(r.path,v)),commit:async()=>ops.forEach(op=>op())}}};
 const readAccess=async uid=>{stats.reads++;return {premiumFeatures:values.get('fixtureEntitlements/'+uid)?.enabled===false?[]:['connectedLibraries']}};
 const service=()=>discoveryAlerts({db,readAccess,project:()=> 'thousandth-chapter-dev',now:()=>time,deliverAlert:async m=>delivered.push(m),cacheDeltas:true,persistDeltas:true,cacheOwnedBaselines:enabled});
 let worker=service();
 values.set('approvedUsers/'+owner,{enabled:true});values.set('approvedUsers/'+guest,{enabled:true});
 values.set('users/'+guest+'/preferences/notifications',{wishlistMatch:true});
 values.set('libraryConnectionsV1/'+link,{ownerUid:owner,guestUid:guest,status:'accepted',acceptedAt:stamp-1,collections:['owned']});
 for(let i=0;i<size;i++)values.set(ownedPath+'/b'+String(i).padStart(4,'0'),{owned:true,title:'Owned '+i,author:'Fixture',notes:'private'});
 for(let i=0;i<100;i++)values.set(wishPath+'/old'+i,{wishlist:true,title:'Unmatched '+i,author:'Fixture'});
 function event(uid,id,before,after){return {params:{uid,bookId:id},data:{before:{data:()=>clone(before)},after:{data:()=>clone(after)}}}}
 async function change(uid,id,after,dispatch=true){const p='users/'+uid+'/books/'+id,before=values.get(p);if(after===undefined)values.delete(p);else values.set(p,clone(after));time++;
  const e=event(uid,id,before,after);if(dispatch)await worker.bookEvent(e);return e
 }
 const wish=(id,title,author='Fixture')=>change(guest,id,{wishlist:true,title,author});
 return {values,stats,delivered,projectionWrites,change,wish,event,dispatch:e=>worker.bookEvent(e),restart:()=>{worker=service()},hook:fn=>{hook=fn},
  receipts:()=>[...values.keys()].filter(k=>k.startsWith('wishlistMatchReceiptsV1/')).sort(),
  clearStats:()=>Object.keys(stats).forEach(k=>stats[k]=0)};
}
const candidate=require.resolve('../functions-push/discovery');
async function scenario(modulePath){
 const f=fixture(modulePath);
 for(let i=0;i<35;i++){
  if(i===15)f.restart();
  await f.wish('new'+i,'Owned '+i);
 }
 return f;
}
(async()=>{
 const f=await scenario(candidate);
 assert.equal(f.receipts().length,35);assert.equal(f.delivered.length,35);
 assert.equal(f.stats.ownerQueries,1,'one cold inventory scan only');
 assert.equal(f.stats.ownerQueryDocs,864);
 assert.equal(f.values.get(projectionPath).count,864);
 const serialized=JSON.stringify(f.values.get(projectionPath));
 assert(!serialized.includes('Owned '));assert(!serialized.includes('Fixture'));assert(!serialized.includes('private'));
 if(baselineRoot){
  const before=await scenario(path.join(baselineRoot,'functions-push/discovery.js'));
  assert.deepEqual(f.receipts(),before.receipts(),'exact legacy receipt keys unchanged');
  assert.equal(f.delivered.length,before.delivered.length,'match notifications unchanged');
  console.log(JSON.stringify({scenario:'35 added wishes, 864 owned books, 100 existing wishes; cold restart in middle',baseline:before.stats,candidate:f.stats,notifications:f.delivered.length,receipts:f.receipts().length}));
 }else console.log(JSON.stringify({scenario:'35 added wishes, 864 owned books, 100 existing wishes',candidate:f.stats}));
 // Invalidation-only rollout: new writers populate the revision fence, but
 // no projection reader is activated until explicitly enabled.
 const disabled=fixture(candidate,20,false);
 await disabled.change(owner,'new',{owned:true,title:'New owned',author:'Fixture'});
 await disabled.wish('disabledA','Owned 1');await disabled.wish('disabledB','Owned 2');
 assert.equal(disabled.stats.ownerQueries,2);assert.equal(disabled.stats.projectionReads,0);
 assert.equal(disabled.values.get(projectionPath)?.rows,undefined);
 assert.equal(disabled.receipts().length,2);
 // Exact author/title and normalized ISBN edition matching stay equivalent.
 const a={owned:true,title:'Edition A',author:'Author',isbn:'9780306406157'};
 await f.change(owner,'isbnOwner',a);
 await f.change(guest,'isbnWish',{wishlist:true,title:'Edition B',author:'Someone',isbn:'0306406152'});
 assert.equal(f.receipts().length,36);
 // New owner data invalidates; adding an owner book still resolves a single ID
 // and matches an existing wish even if the previous projection was warm.
 await f.wish('later','Not owned yet');
 await f.change(owner,'newOwned',{owned:true,title:'Not owned yet',author:'Fixture'});
 assert.equal(f.receipts().length,37);
 // A late deletion of the first matching copy must not suppress a second copy.
 await f.change(owner,'aa-copy',{owned:true,title:'Duplicate',author:'Fixture'});
 await f.change(owner,'zz-copy',{owned:true,title:'Duplicate',author:'Fixture'});
 await f.wish('prime','No match'); // seed projection
 const pending=await f.change(owner,'aa-copy',undefined,false); // delay trigger
 await f.wish('duplicate','Duplicate');
 assert.equal(f.receipts().length,38,'fallback finds the remaining live copy');
 await f.dispatch(pending);
 // A removal before the trigger without a replacement cannot send a match.
 await f.change(owner,'only',{owned:true,title:'Removed',author:'Fixture'});
 await f.wish('prime2','No match 2');
 const removed=await f.change(owner,'only',undefined,false);
 await f.wish('removed','Removed');
 assert.equal(f.receipts().length,38);
 await f.dispatch(removed);
 // An event replay must never add a second notification or receipt.
 const previous=f.delivered.length;
 await f.dispatch(f.event(guest,'duplicate',undefined,f.values.get(wishPath+'/duplicate')));
 assert.equal(f.delivered.length,previous);
 // Guest opt-out or revoked connection: never read inventory or send.
 f.clearStats();f.values.set('users/'+guest+'/preferences/notifications',{wishlistMatch:false});
 await f.wish('optedOut','Owned 100');
 assert.equal(f.delivered.length,previous);assert.equal(f.stats.ownerQueries,0);assert.equal(f.stats.projectionReads,0);
 f.values.set('users/'+guest+'/preferences/notifications',{wishlistMatch:true});
 f.values.set('libraryConnectionsV1/'+link,{ownerUid:owner,guestUid:guest,status:'revoked',acceptedAt:stamp-1,collections:['owned']});
 await f.wish('revoked','Owned 101');assert.equal(f.delivered.length,previous);assert.equal(f.stats.projectionReads,0);
 // Deleted/disabled owners cannot reseed a personal cache.
 f.values.set('libraryConnectionsV1/'+link,{ownerUid:owner,guestUid:guest,status:'accepted',acceptedAt:stamp-1,collections:['owned']});
 f.values.set('approvedUsers/'+owner,{enabled:false,deleting:true});f.values.delete(projectionPath);
 await f.change(owner,'postDelete',{owned:true,title:'Deleted owner',author:'Fixture'});
 await f.wish('disabled','Owned 102');
 assert(!f.values.has(projectionPath));assert.equal(f.delivered.length,previous);
 // The owner may remain approved but lose the Premium entitlement.
 f.values.set('approvedUsers/'+owner,{enabled:true});
 f.values.set('fixtureEntitlements/'+owner,{enabled:false});
 f.clearStats();await f.wish('expired','Owned 103');
 assert.equal(f.delivered.length,previous);assert.equal(f.stats.projectionReads,0);
 f.values.set('fixtureEntitlements/'+owner,{enabled:true});
 // Revocation after the cold query but before delivery must suppress a match.
 const denied=fixture(candidate,20);
 denied.hook(({prefix})=>{if(prefix===ownedPath)denied.values.set('fixtureEntitlements/'+owner,{enabled:false})});
 await denied.wish('midFlight','Owned 1');assert.equal(denied.delivered.length,0);assert.equal(denied.receipts().length,0);
 // Seed race: invalidate between inventory scan and transaction; stale seed
 // must not overwrite the new fence. The owner delta later covers new matches.
 const race=fixture(candidate,20);
 let injected=false;
 race.hook(async({prefix})=>{
  if(prefix!==ownedPath||injected)return;
  injected=true;
  await race.change(owner,'raced',{owned:true,title:'Raced',author:'Fixture'});
 });
 await race.wish('race','Raced');
 assert(injected);assert(!race.projectionWrites.some(r=>r.rows&&r.count===20),'stale 20-book seed cannot overwrite the new fence');
 assert.equal(race.receipts().length,1,'overlap handled by owner delta/serialized work');
 race.hook(null);await race.wish('afterRace','Owned 1');
 assert.equal(race.receipts().length,2);assert.equal(race.values.get(projectionPath).count,21);
 // Over-cap projection never silently drops any books.
 const oversized=fixture(candidate,1001);
 await oversized.wish('last','Owned 1000');assert.equal(oversized.receipts().length,1);
 assert(!oversized.values.get(projectionPath)?.rows);
 console.log('PASS durable projection, restart, exact receipt identity, ISBN, owner delta, invalidation race, stale duplicate fallback, deletion, replay, opt-out, revocation, account deletion, over-cap fallback');
})().catch(e=>{console.error(e);process.exitCode=1});
