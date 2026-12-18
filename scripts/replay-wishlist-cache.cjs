'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const roots={original:process.env.TTC_ORIGINAL_SOURCE,deployed:process.env.TTC_DEPLOYED_SOURCE,candidate:path.resolve(__dirname,'..')};
assert(roots.original&&roots.deployed,'Set TTC_ORIGINAL_SOURCE and TTC_DEPLOYED_SOURCE to exact baseline worktrees.');
const start=Date.UTC(2026,11,18,13);
const totalEvents=75, finalLibrary=864;
function runDb(){
 let time=start,version=0, data=new Map(),counts={reads:0,lookups:0,missing:0,queries:0,queryDocs:0,goalScans:0,goalDocs:0,wishlistQueries:0,wishlistDocs:0,connectionQueries:0,connectionDocs:0,digestReads:0,writes:0};
 const stamp=(v=version)=>({seconds:Math.floor(time/1000),nanoseconds:v%1e9,toMillis:()=>time,isEqual:o=>o?.version===v,version:v});
 const put=(p,row,count=false)=>{if(count)counts.writes++;if(row===undefined)data.delete(p);else data.set(p,{row,version:++version});};
 const snap=p=>{const entry=data.get(p);return {id:p.split('/').at(-1),ref:doc(p),exists:!!entry,data:()=>entry?.row,updateTime:entry?stamp(entry.version):undefined}};
 const lookup=p=>{counts.reads++;counts.lookups++;if(!data.has(p))counts.missing++;if(p.startsWith('sharedBookDigestsV1/'))counts.digestReads++;return snap(p)};
 const doc=p=>({path:p,id:p.split('/').at(-1),collection:k=>collection(p+'/'+k),get:async()=>lookup(p),set:async(row,opts)=>put(p,opts?.merge?{...data.get(p)?.row,...row}:row,true),delete:async()=>put(p,undefined,true),create:async row=>{if(data.has(p))throw Object.assign(Error('already exists'),{code:6});put(p,row,true)}});
 const collection=prefix=>({path:prefix,doc:id=>doc(prefix+'/'+id),filters:[],where(k,op,v){this.filters.push(r=>op==='=='?r[k]===v:op==='<='?r[k]<=v:op==='!='?r[k]!==v:false);return this},orderBy(){return this},limit(n){this.n=n;return this},select(...fields){this.fields=fields;return this},
 async get(){
  const docs=[...data.keys()].filter(p=>p.slice(0,p.lastIndexOf('/'))===prefix&&this.filters.every(f=>f(data.get(p).row))).slice(0,this.n).map(snap);
  const n=Math.max(docs.length,1);counts.reads+=n;counts.queries++;counts.queryDocs+=docs.length;
  if(prefix==='users/u/books'&&this.fields?.join(',')==='owned,borrowed,format,readings'){counts.goalScans++;counts.goalDocs+=docs.length;}
  if(prefix==='users/g/books'&&this.fields?.join(',')==='title,author,isbn'){counts.wishlistQueries++;counts.wishlistDocs+=docs.length;}
  if(prefix==='libraryConnectionsV1'){counts.connectionQueries++;counts.connectionDocs+=docs.length;}
  return {docs};
 }});
 const db={doc,collection,getAll:async(...args)=>{args.pop();return Promise.all(args.map(r=>r.get()))},batch:()=>{const ops=[];return {set:(r,d,o)=>ops.push(()=>put(r.path,o?.merge?{...data.get(r.path)?.row,...d}:d,true)),delete:r=>ops.push(()=>put(r.path,undefined,true)),commit:async()=>ops.forEach(f=>f())}},
 runTransaction:async fn=>{const ops=[];const result=await fn({get:r=>{assert.equal(ops.length,0,'read after write in transaction');return r.get()},set:(r,d,o)=>ops.push(()=>put(r.path,o?.merge?{...data.get(r.path)?.row,...d}:d,true)),delete:r=>ops.push(()=>put(r.path,undefined,true))});ops.forEach(f=>f());return result;}};
 return {db,put,snap,counts,now:()=>time,advance:()=>{time+=Math.floor(3600000/totalEvents)},stamp};
}
async function replay({role,adds,wishes,stale,linked,pushEnabled,coldEvery=0}){
 const {db,put,snap,counts,now,advance,stamp}=runDb();
 const m=p=>require(path.resolve(roots[role],'functions-push',p));
 const {milestoneService}=m('milestones.js'),{pushService}=m('push.js'),{discoveryAlerts}=m('discovery.js'),{sharedEvents}=m('shared-changes.js'),{matchingEvent}=m('private-book-matching.js'),{borrowedReminders}=m('borrowed-reminders.js');
 const project=()=> 'thousandth-chapter-dev';
 const startBooks=finalLibrary-adds;
 const addedBooks=[];
 const prefs={readingGoal:false,collectionGoal:true};
 put('approvedUsers/u',{enabled:true});put('approvedUsers/g',{enabled:true});
 put('users/u/preferences/notifications',prefs);
 put('users/u/preferences/library',{ownershipGoal:1000,userProfile:{firstName:'Test',lastName:'Owner'}});
 put('users/g/preferences/notifications',{bookAdded:pushEnabled,email_bookAdded:false,wishlistMatch:true});
 for(let i=0;i<startBooks;i++)put('users/u/books/base'+i,{owned:true,format:i<700?'Paperback':'Kindle',title:'Existing '+i,author:'Fixture'});
 const goalState={at:1,key:'collection:1000',year:2026,gap:stale?0:300,enabled:true,settled:false};
 put('goalMilestoneStatesV1/u',{collectionGoal:goalState});
 if(linked)put('libraryConnectionsV1/link',{ownerUid:'u',guestUid:'g',status:'accepted',acceptedAt:start-1000,collections:['owned'],libraryName:'Synthetic Library'});
 const crypto=require('node:crypto');
 const token='z'.repeat(80);const tokenId=crypto.createHash('sha256').update(token).digest('hex');
 if(linked&&pushEnabled)put('pushDevicesV1/'+tokenId,{uid:'g',token,platform:'android',expiresAt:start+86400000,updatedAt:start});
 for(let i=0;i<wishes;i++)put('users/g/books/w'+i,{wishlist:true,title:i<Math.floor(adds/10)?'New '+i*10:'Wishlist '+i,author:'Fixture'});
 const messages=[];
 const alerts=pushService({db,project,now,messaging:{send:async x=>messages.push(x)}});
 const goals=milestoneService({db,project,now,deliverAlert:alerts.deliverAlert});
 let discovery=discoveryAlerts({db,project,now,deliverAlert:alerts.deliverAlert,cacheDeltas:role==='candidate'});
 const shared=sharedEvents({db:()=>db,serverTimestamp:stamp});
 const match=matchingEvent(()=>db);
 const loans=borrowedReminders({db,now,deliverAlert:alerts.deliverAlert});
 let additions=0,edits=0;
 for(let i=0;i<totalEvents;i++){
  // evenly distribute real additions over the 75 observed trigger requests
  const add=Math.floor((i+1)*adds/totalEvents)>Math.floor(i*adds/totalEvents);
  const id=add?'new'+additions++:'base'+edits++;
  const bookPath='users/u/books/'+id;
  const before=snap(bookPath);
  const record=add?{owned:true,format:'Paperback',title:'New '+(additions-1),author:'Fixture'}:{...before.data(),notes:'Edited '+i};
  put(bookPath,record);
  const after=snap(bookPath);
  const event={id:'fixture-'+i,params:{uid:'u',bookId:id},data:{before,after}};
  if(role==='candidate'&&coldEvery&&i>0&&i%coldEvery===0){const file=path.resolve(roots[role],'functions-push','discovery.js');delete require.cache[require.resolve(file)];discovery=require(file).discoveryAlerts({db,project,now,deliverAlert:alerts.deliverAlert,cacheDeltas:true});}
  let links;const readLinks=role!=='original'?()=>links??=db.collection('libraryConnectionsV1').where('ownerUid','==','u').limit(200).get():undefined;
  // Same module paths as the live book handler; sequential transaction execution
  // isolates deterministic document-read counts from deployment retry timing.
  await match(event);await alerts.bookEvent(event,readLinks);await loans.bookEvent(event);await goals.bookEvent(event);await discovery.bookEvent(event,readLinks);await shared.book(event,readLinks);
  advance();
 }
 assert.equal(additions,adds);assert.equal(edits,totalEvents-adds);
 assert(!messages.some(m=>m.data.kind==='collectionGoal'),'cannot announce unreached collection goal');
 return {...counts,pushes:messages.length,bookAddedPushes:messages.filter(x=>x.data.kind==='bookAdded').length,wishlistPushes:messages.filter(x=>x.data.kind==='wishlistMatch').length};
}
(async()=>{
 const results=[];
 for(const scenario of [
  {adds:30,wishes:100,stale:true,linked:true,pushEnabled:true},
  {adds:35,wishes:100,stale:true,linked:true,pushEnabled:true},
  {adds:40,wishes:100,stale:true,linked:true,pushEnabled:true},
  {adds:35,wishes:100,stale:false,linked:true,pushEnabled:true},
  {adds:35,wishes:100,stale:true,linked:true,pushEnabled:true,coldEvery:10},
  {adds:35,wishes:100,stale:true,linked:true,pushEnabled:true,coldEvery:1},
  {adds:35,wishes:500,stale:true,linked:true,pushEnabled:true}
 ]){
  const old=await replay({...scenario,role:'original'}),current=await replay({...scenario,role:'deployed'}),candidate=await replay({...scenario,role:'candidate'});
  assert.equal(current.bookAddedPushes,old.bookAddedPushes);assert.equal(current.wishlistPushes,old.wishlistPushes);
  assert.equal(candidate.bookAddedPushes,old.bookAddedPushes);assert.equal(candidate.wishlistPushes,old.wishlistPushes);
  results.push({scenario,old,current,candidate,saved:old.reads-candidate.reads,pct:100*(old.reads-candidate.reads)/old.reads,additional:current.reads-candidate.reads});
 }
 console.log(JSON.stringify(results,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
