'use strict';
const assert=require('node:assert/strict');
const {pushService}=require('../functions-push/push');
const {discoveryAlerts}=require('../functions-push/discovery');
const {sharedEvents}=require('../functions-push/shared-changes');
const stamp=Date.UTC(2026,11,18,12);
const map=new Map(), counts={links:0,linkDocs:0,digest:0,guestApproval:0,all:0}, written=[];
const doc=path=>({path,id:path.split('/').at(-1),collection:key=>collection(path+'/'+key),get:async()=>{counts.all++;if(path==='approvedUsers/b')counts.guestApproval++;if(path.startsWith('sharedBookDigestsV1/'))counts.digest++;return snap(path)},delete:async()=>map.delete(path)});
const snap=path=>({ref:doc(path),id:path.split('/').at(-1),exists:map.has(path),data:()=>map.get(path),updateTime:{seconds:1,nanoseconds:10}});
const collection=prefix=>({doc:id=>doc(prefix+'/'+id),where(k,op,v){this.filter=r=>op==='=='?r[k]===v:r[k]<=v;return this},limit(n){this.cap=n;return this},select(){return this},async get(){
 const docs=[...map.keys()].filter(k=>k.slice(0,k.lastIndexOf('/'))===prefix&&(!this.filter||this.filter(map.get(k)))).slice(0,this.cap).map(snap);
 counts.all+=Math.max(docs.length,1);
 if(prefix==='libraryConnectionsV1'){counts.links++;counts.linkDocs+=Math.max(docs.length,1);}
 return {docs};
}});
const set=(ref,value)=>{map.set(ref.path,value);written.push(ref.path)};
const db={doc,collection,runTransaction:async cb=>{let wrote=false;return cb({get:r=>{assert(!wrote,'Firestore transactions must read before writing');return r.get()},set:(...a)=>{wrote=true;set(...a)},delete:r=>{wrote=true;return r.delete()}})},batch:()=>({set,commit:async()=>{}})};
const project=()=> 'thousandth-chapter-dev', now=()=>stamp;
const alerts=pushService({db,messaging:{send:async()=>{}},project,now});
const discovery=discoveryAlerts({db,project,now,deliverAlert:async()=>{}});
const shared=sharedEvents({db:()=>db,serverTimestamp:()=>stamp});
function reset(){Object.keys(counts).forEach(k=>counts[k]=0)}
function seed(){
 map.clear();written.length=0;reset();
 map.set('approvedUsers/a',{enabled:true});map.set('approvedUsers/b',{enabled:true});
 map.set('libraryConnectionsV1/ab',{ownerUid:'a',guestUid:'b',status:'accepted',acceptedAt:stamp-1,collections:['owned']});
 map.set('users/b/preferences/notifications',{bookAdded:false,email_bookAdded:false,wishlistMatch:false});
}
async function simulate(id,sharedQuery=true){
 const record={title:'Book '+id,author:'Author',owned:true};
 map.set('users/a/books/'+id,record);
 const event={id:'event-'+id,params:{uid:'a',bookId:id},data:{before:{data:()=>undefined,exists:false},after:{data:()=>record,updateTime:{toMillis:()=>stamp}}}};
 let links;
 const read=sharedQuery?()=>links??=db.collection('libraryConnectionsV1').where('ownerUid','==','a').limit(200).get():undefined;
 await Promise.all([alerts.bookEvent(event,read),discovery.bookEvent(event,read),shared.book(event,read)]);
}
(async()=>{
 seed();
 for(let i=0;i<45;i++)await simulate('x'+i);
 assert.equal(counts.links,45,'one owner-connection lookup per save');
 assert.equal(counts.digest,0,'no reads of disabled/non-digest queues');
 assert.equal(counts.guestApproval,90,'one push authoritative grant read + one wishlist opt-in grant read per event');
 assert.equal(written.filter(p=>p.startsWith('pushEventDeliveriesV1/')).length,90,'replay receipts preserved');
 assert.equal(written.filter(p=>p.startsWith('sharedChangesV1/')).length,45,'shared sync change marks preserved');
 console.log('45 adds: '+JSON.stringify(counts));
 seed();
 map.set('users/b/preferences/notifications',{bookAdded:false,email_bookAdded:true,bookAddedDigest:true,wishlistMatch:false});
 await simulate('digest');assert.equal(counts.digest,2,'requested email digest still reads both documents');
 assert(written.some(p=>p.startsWith('sharedBookDigestsV1/')));
 seed();
 map.set('libraryConnectionsV1/ab',{ownerUid:'a',guestUid:'b',status:'accepted',acceptedAt:stamp-1,collections:['wishlist']});
 await simulate('out-of-scope');assert.equal(counts.digest,0);assert(!written.some(p=>p.startsWith('pushEventDeliveriesV1/')));assert(!written.some(p=>p.startsWith('sharedChangesV1/')));
 seed();map.set('approvedUsers/b',{enabled:false});await simulate('revoked');assert(!written.some(p=>p.startsWith('pushEventDeliveriesV1/')));
 seed();await simulate('1');map.delete('libraryConnectionsV1/ab');await simulate('2');assert.equal(counts.links,2,'no cross-event permission cache');assert.equal(written.filter(p=>p.startsWith('pushEventDeliveriesV1/')).length,2);
 console.log('PASS fanout consolidation, digest opt-in, no ineligible alert, revocation, no cross-event cache and shared sync markers');
})().catch(e=>{console.error(e);process.exitCode=1});
