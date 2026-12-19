'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const root=process.cwd();
const start=Date.UTC(2026,11,18,13);
const totalEvents=2, finalLibrary=204;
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
  if(prefix.endsWith('/books')&&this.fields?.join(',')==='owned,borrowed,format,readings'){counts.goalScans++;counts.goalDocs+=docs.length;}
  if(prefix.endsWith('/books')&&this.fields?.join(',')==='title,author,isbn'){counts.wishlistQueries++;counts.wishlistDocs+=docs.length;}
  if(prefix==='libraryConnectionsV1'){counts.connectionQueries++;counts.connectionDocs+=docs.length;}
  return {docs};
 }});
 const db={doc,collection,getAll:async(...args)=>{args.pop();return Promise.all(args.map(r=>r.get()))},batch:()=>{const ops=[];return {set:(r,d,o)=>ops.push(()=>put(r.path,o?.merge?{...data.get(r.path)?.row,...d}:d,true)),delete:r=>ops.push(()=>put(r.path,undefined,true)),commit:async()=>ops.forEach(f=>f())}},
 runTransaction:async fn=>{const ops=[];const result=await fn({get:r=>{assert.equal(ops.length,0,'read after write in transaction');return r.get()},set:(r,d,o)=>ops.push(()=>put(r.path,o?.merge?{...data.get(r.path)?.row,...d}:d,true)),delete:r=>ops.push(()=>put(r.path,undefined,true))});ops.forEach(f=>f());return result;}};
 return {db,put,snap,counts,now:()=>time,advance:()=>{time+=60000},stamp};
}
async function replay({dir,adds,wishes,stale,linked,pushEnabled,coldEvery=0,context,ownerUid,guestUid,barrier}){
 const {db,put,snap,counts,now,advance,stamp}=context;
 const linkId=require('node:crypto').createHash('sha256').update(ownerUid).digest('hex');
 const m=p=>require(path.join(root,dir,'functions-push',p));
 const {milestoneService}=m('milestones.js'),{pushService}=m('push.js'),{discoveryAlerts}=m('discovery.js'),{sharedEvents}=m('shared-changes.js'),{matchingEvent}=m('private-book-matching.js'),{borrowedReminders}=m('borrowed-reminders.js');
 const project=()=> 'thousandth-chapter-dev';
 const startBooks=finalLibrary-adds;
 const addedBooks=[];
 const prefs={readingGoal:false,collectionGoal:true};
 put('approvedUsers/'+ownerUid,{enabled:true});put('approvedUsers/'+guestUid,{enabled:true});
 put('users/'+ownerUid+'/preferences/notifications',prefs);
 put('users/'+ownerUid+'/preferences/library',{ownershipGoal:1000,userProfile:{firstName:'Test',lastName:'Owner'}});
 put('users/'+guestUid+'/preferences/notifications',{bookAdded:pushEnabled,email_bookAdded:false,wishlistMatch:true});
 for(let i=0;i<startBooks;i++)put('users/'+ownerUid+'/books/base'+i,{owned:true,format:i<700?'Paperback':'Kindle',title:'Existing '+i,author:'Fixture'});
 const goalState={at:1,key:'collection:1000',year:2026,gap:stale?0:300,enabled:true,settled:false};
 put('goalMilestoneStatesV1/'+ownerUid,{collectionGoal:goalState});
 if(linked)put('libraryConnectionsV1/'+linkId,{ownerUid,guestUid,status:'accepted',acceptedAt:start-1000,collections:['owned'],libraryName:'Synthetic Library'});
 const crypto=require('node:crypto');
 const token=(guestUid+'z'.repeat(80)).slice(0,80);const tokenId=crypto.createHash('sha256').update(token).digest('hex');
 if(linked&&pushEnabled)put('pushDevicesV1/'+tokenId,{uid:guestUid,token,platform:'android',expiresAt:start+86400000,updatedAt:start});
 for(let i=0;i<wishes;i++)put('users/'+guestUid+'/books/w'+i,{wishlist:true,title:i<adds?'New '+i:'Wishlist '+i,author:'Fixture'});
 const messages=[];
 const alerts=pushService({db,project,now,messaging:{send:async x=>messages.push(x)}});
 const goals=milestoneService({db,project,now,deliverAlert:alerts.deliverAlert});
 let discovery=discoveryAlerts({db,project,now,deliverAlert:alerts.deliverAlert,cacheDeltas:dir==='wishlist-candidate'||dir==='efficiency-candidate',persistDeltas:dir==='efficiency-candidate'});
 const shared=sharedEvents({db:()=>db,serverTimestamp:stamp});
 const match=matchingEvent(()=>db);
 const loans=borrowedReminders({db,now,deliverAlert:alerts.deliverAlert});
 let additions=0,edits=0;
 for(let i=0;i<totalEvents;i++){
  // evenly distribute real additions over the 75 observed trigger requests
  const add=Math.floor((i+1)*adds/totalEvents)>Math.floor(i*adds/totalEvents);
  const id=add?'new'+additions++:'base'+edits++;
  const bookPath='users/'+ownerUid+'/books/'+id;
  const before=snap(bookPath);
  const record=add?{owned:true,format:'Paperback',title:'New '+(additions-1),author:'Fixture'}:{...before.data(),notes:'Edited '+i};
  put(bookPath,record);
  const after=snap(bookPath);
  const event={id:'fixture-'+ownerUid+'-'+i,params:{uid:ownerUid,bookId:id},data:{before,after}};
  if(['wishlist-candidate','efficiency-candidate'].includes(dir)&&i>0){const file=path.join(root,dir,'functions-push','discovery.js');delete require.cache[require.resolve(file)];discovery=require(file).discoveryAlerts({db,project,now,deliverAlert:alerts.deliverAlert,cacheDeltas:true,persistDeltas:dir==='efficiency-candidate'});}
  let links;const readLinks=dir!=='baseline-fixture'?()=>links??=db.collection('libraryConnectionsV1').where('ownerUid','==',ownerUid).limit(200).get():undefined;
  // Same module paths as the live book handler; sequential transaction execution
  // isolates deterministic document-read counts from deployment retry timing.
  await match(event);await alerts.bookEvent(event,readLinks);await loans.bookEvent(event);await goals.bookEvent(event);await discovery.bookEvent(event,readLinks);await shared.book(event,readLinks);
  await barrier(i);
 }
 assert.equal(additions,adds);assert.equal(edits,totalEvents-adds);
 assert(!messages.some(m=>m.data.kind==='collectionGoal'),'cannot announce unreached collection goal');
 return {...counts,pushes:messages.length,bookAddedPushes:messages.filter(x=>x.data.kind==='bookAdded').length,wishlistPushes:messages.filter(x=>x.data.kind==='wishlistMatch').length};
}

function diff(after,before){return Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-(before[k]||0)]));}
async function cohort(dir,linked,N=50){
 const context=runDb(),counts=context.counts,snapshots=[];
 const connected=linked===true?N:linked===false?0:linked;
 let arrivals=0,resolveWave;
 let gate=new Promise(resolve=>{resolveWave=resolve});
 const zero={...counts};
 async function barrier(i){
  const wait=gate;
  if(++arrivals===N){snapshots[i]={...counts};arrivals=0;context.advance();const finish=resolveWave;gate=new Promise(resolve=>{resolveWave=resolve});finish();}
  await wait;
 }
 const results=await Promise.all(Array.from({length:N},(_,i)=>replay({dir,adds:2,wishes:i<connected?100:0,stale:false,linked:i<connected,pushEnabled:i<connected,context,ownerUid:'owner-'+i,guestUid:'guest-'+i,barrier})));
 const messages=results.reduce((a,b)=>({added:a.added+b.bookAddedPushes,match:a.match+b.wishlistPushes}),{added:0,match:0});
 assert.equal(messages.added,connected*2);
 assert.equal(messages.match,connected*2);
 return {dir,linked,connected,users:N,cold:diff(snapshots[0],zero),subsequentCold:diff(snapshots[1],snapshots[0]),messages};
}
(async()=>{
 const results=[];
 for(const [N,linked] of [[50,true],[20,5],[20,true],[20,false],[50,false]])for(const dir of ['wishlist-candidate','efficiency-candidate']){
  results.push(await cohort(dir,linked,N));
 }
 console.log(JSON.stringify(results,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
