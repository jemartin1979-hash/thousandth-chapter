'use strict';
const assert=require('node:assert/strict');
const {liveWork}=require('../functions-push/live-work');
const {discoveryAlerts}=require('../functions-push/discovery');
const {alertDispatcher}=require('../functions-push/alert-channels');
const {borrowedReminders}=require('../functions-push/borrowed-reminders');
const values=new Map();
const snapshot=path=>({ref:doc(path),id:path.split('/').at(-1),exists:values.has(path),data:()=>values.get(path),updateTime:{isEqual:()=>true}});
const doc=path=>({path,get:async()=>snapshot(path),delete:async()=>values.delete(path)});
const set=(ref,row)=>values.set(ref.path,row);
const db={doc,runTransaction:async cb=>cb({get:r=>r.get(),set,delete:r=>r.delete()}),batch:()=>({set,commit:async()=>{}}),
 collection:prefix=>({doc:id=>doc(prefix+'/'+id),where(key,op,value){this.test=row=>op==='=='?row[key]===value:row[key]<=value;return this},limit(){return this},select(){return this},orderBy(){return this},
 get:async function(){return {docs:[...values.keys()].filter(k=>k.slice(0,k.lastIndexOf('/'))===prefix&&this.test(values.get(k))).map(snapshot)}}})};
let inventoryReads=0;
db.getAll=async (...refs)=>{
 const {fieldMask}=refs.pop();assert(!fieldMask.includes('cover'));inventoryReads+=refs.length;
 return Promise.all(refs.map(ref=>ref.get()))
};
const now=()=>Date.UTC(2026,11,13,15);
const project=()=>'thousandth-chapter-dev';
async function verify(){
 const ref=doc('queue/test');let runs=0;
 const task=async()=>{if(++runs===1)await liveWork(db,ref,{uid:'a'},task,now)};
 await liveWork(db,ref,{uid:'a'},task,now);
 assert.equal(runs,2);assert(!values.has(ref.path));
 const delivered=[];
 const channels={project,db,now,deliverAlert:async msg=>delivered.push(msg)};
 const service=discoveryAlerts(channels);
 for(const u of ['a','b'])values.set('approvedUsers/'+u,{enabled:true});
 values.set('libraryConnectionsV1/id',{ownerUid:'a',guestUid:'b',acceptedAt:now()-1,status:'accepted',collections:['owned']});
 const title={title:'Test',author:'Reader',format:'Paperback'};
 const book={...title,owned:true};
 values.set('users/a/books/1',book);
 values.set('users/b/books/2',{...title,wishlist:true});
 const change=after=>({params:{uid:'a',bookId:'1'},data:{before:{data:()=>undefined},after:{data:()=>after}}});
 await service.bookEvent(change(book));assert.equal(delivered.length,0,'Missing wishlist preference must be OFF');assert.equal(inventoryReads,0);
 values.set('users/b/preferences/notifications',{wishlistMatch:true});
 await service.bookEvent(change(book));await service.bookEvent(change(book));
 assert.deepEqual(delivered.map(d=>[d.uid,d.kind]),[['b','wishlistMatch']]);
 values.set('users/b/preferences/notifications',{wishlistMatch:false});
 values.set('users/b/books/3',{...title,wishlist:true});
 await service.bookEvent(change(book));assert.equal(delivered.length,1);
 assert.equal(inventoryReads,2);
 values.delete('users/b/preferences/notifications');
 await service.bookEvent(change(book));assert.equal(delivered.length,1,'Missing preference after opt-out stays OFF');assert.equal(inventoryReads,2);
 values.set('users/b/preferences/notifications',{wishlistMatch:true});
 const guestBooks=['users/b/books/2','users/b/books/3'];
 for(const k of guestBooks)values.delete(k);
 await service.bookEvent(change(book));assert.equal(inventoryReads,2,'empty wishlists skip inventory');
 for(let i=0;i<700;i++)values.set('users/a/books/'+(i+10),{owned:true,title:'Book '+i,author:'Reader'});
 values.set(guestBooks[0],{title:'Book 0',author:'Reader',wishlist:true});
 const edit=(key)=>service.bookEvent({...change(values.get('users/a/books/'+key)),params:{uid:'a',bookId:String(key)}});
 const beforeReads=inventoryReads;
 const orig=db.collection;
 db.collection=prefix=>{
  const q=orig(prefix);
  if(prefix==='users/a/books')q.where=()=>assert.fail('unexpected owner collection scan');
  return q
 };
 for(let i=0;i<45;i++)await edit(11+i);
 assert.equal(inventoryReads-beforeReads,45);
 assert.equal(delivered.length,1,'unchanged books cannot trigger a match');
 await edit(10);await edit(10);assert.equal(delivered.length,2);
 values.set(guestBooks[1],{title:'Book 99',author:'Reader',wishlist:true});
 const getAll=db.getAll;let pending=true;
 db.getAll=async(...refs)=>{
  if(pending){pending=false;await edit(108);await edit(109)}
  return getAll(...refs)
 };
 await edit(107);assert.equal(delivered.length,3,'overlap retains all book IDs');
 db.getAll=getAll;db.collection=orig;
 console.log('PASS 45 additions, 45 targeted inventory results, zero inventory queries, matching, replay and opt-out');
 const due={borrowed:true,returnDueDate:'2026-12-13',returnDueZone:'America/Chicago'};
 values.set('users/a/books/1',due);
 await borrowedReminders(channels).bookEvent(change(due));assert.equal(delivered.at(-1).kind,'borrowedDue');
 assert.equal(delivered.at(-1).triggerAt,now());
 console.log('PASS overlapping changes, instant wishlist matches, duplicate suppression, opt-out and local due-time delivery');
}
verify().catch(e=>{console.error(e);process.exitCode=1});
