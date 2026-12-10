const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const s=fs.readFileSync('app.js','utf8');
const block=s.slice(s.indexOf('const SHARED_CHECK_MS='),s.indexOf('let connectedCache=null'));
const ctx=vm.createContext({equalCanonical:(a,b)=>JSON.stringify(a)===JSON.stringify(b),sharedRowScope:k=>({recent:'recent',finished:'readHistory',reading:'readingStatus',tbr:'tbr',wishlist:'wishlist'})[k]});
vm.runInContext(block+'\n'+s.slice(s.indexOf('function connectedBookSource('),s.indexOf('function wishlistMatchSources(')),ctx);
const create=vm.runInContext('createConnectedCache',ctx);
(async()=>{
 let time=1000,allowed=true,online=true,active=true,granted=['owned','tbr'],disk=null,calls=[],title='First',profile={firstName:'Alice',lastName:'Reader'};
 const call=async data=>{calls.push(data);if(data.action==='list')return {connections:allowed?[{id:'abc',direction:'incoming',status:'accepted',libraryName:'Reader',collections:granted,profile}]:[]};if(data.action==='view'){if(!allowed)throw Object.assign(Error('revoked'),{code:'functions/permission-denied'});return {books:data.cursor?[{title:'Second',owned:true,tbr:true}]:[{title,owned:true,tbr:false}],nextCursor:data.cursor?null:'next',collections:granted,libraryName:'Reader'}};throw Error('Unexpected request')};
 const opts={call,read:async()=>disk,write:async v=>{disk=v},active:()=>active,online:()=>online,homeRows:()=>[{source:'abc',kind:'tbr'}],now:()=>time};
 let cache=create(opts);const a=cache.refresh(),b=cache.refresh();assert.equal(a,b,'coalesced startup requests');await a;
 const attributed=()=>{const state=cache.snapshot();return state.entries.flatMap(e=>(e.rows||[]).map(b=>ctx.connectedBookSource(b,state.connections.find(c=>c.id===e.id))).filter(Boolean))};
 assert.equal(cache.snapshot().entries[0].rows.length,2);assert.equal(cache.getHome({source:'abc',kind:'tbr'}).books.length,1);assert.equal(calls.filter(c=>c.action==='view').length,2);
 assert.equal(attributed()[0].sourceOwnerName,'Alice Reader');assert.doesNotMatch(JSON.stringify(disk),/Alice|sourceOwnerName/,'Profile names are not persisted with shared books');
 calls=[];await cache.refresh();await cache.refresh();assert.equal(calls.length,0,'no repeated network requests while navigating');
 cache=create(opts);assert.equal(cache.snapshot().entries.length,0,'never display persisted rows before online authorization');await cache.refresh();assert.equal(calls.filter(c=>c.action==='view').length,1,'cold restart verifies first page and reuses full local snapshot');
 calls=[];time+=60001;await cache.refresh();assert.equal(calls.filter(c=>c.action==='view').length,1,'normal authorization check does not re-download later pages');
 calls=[];time+=600001;await cache.refresh();assert.equal(calls.filter(c=>c.action==='view').length,2,'periodic full refresh');
 title='Updated';calls=[];time+=60001;await cache.refresh();assert.equal(cache.snapshot().entries[0].rows[0].title,'Updated');assert.equal(calls.filter(c=>c.action==='view').length,2,'changed first page triggers full refresh');
 profile={firstName:'Renamed',lastName:'Reader'};calls=[];time+=60001;await cache.refresh();assert.equal(attributed()[0].sourceOwnerName,'Renamed Reader');assert.equal(calls.filter(c=>c.action==='view').length,1,'Owner attribution uses the existing connection refresh without per-book requests');
 profile=null;time+=60001;await cache.refresh();assert.equal(attributed()[0].sourceOwnerName,'','Unavailable profile clears the previous display name');assert.doesNotMatch(JSON.stringify(disk),/Alice|Renamed|sourceOwnerName/);
 online=false;assert.equal(cache.snapshot().entries.length,0);assert.equal(cache.getHome({source:'abc',kind:'tbr'}),null);assert.equal(attributed().length,0);
 online=true;allowed=false;cache.invalidate();await cache.refresh();assert.equal(cache.snapshot().entries.length,0);assert.equal(disk.length,0,'revocation deletes persisted snapshots');assert.equal(attributed().length,0,'Revoked connections leave no attributed cards');
 allowed=true;granted=['owned','tbr'];cache.invalidate();await cache.refresh();granted=['owned'];time+=60001;await cache.refresh();assert.equal(cache.getHome({source:'abc',kind:'tbr'}),null,'removed scope no longer displayed');
 // Android cold starts must retry a transient connection failure immediately,
 // instead of silently suppressing automatic refreshes for the full check interval.
 let attempts=0;
 const cold=create({...opts,read:async()=>null,write:async()=>{},homeRows:()=>[],call:async data=>{
  if(data.action==='list'){
   attempts++;
   if(attempts===1)throw Object.assign(Error('Token temporarily unavailable'),{code:'functions/unavailable'});
   return {connections:[{id:'abc',direction:'incoming',status:'accepted',libraryName:'Reader',collections:['owned']}]};
  }
  return {books:[{title:'Recovered Book',owned:true}],collections:['owned'],libraryName:'Reader',nextCursor:null};
 }});
 await cold.refresh();
 assert.equal(cold.snapshot().ready,false,'Transient startup error is not reported as disconnected access');
 await cold.refresh();
 assert.equal(attempts,2,'Next automatic retry must revalidate access without waiting a minute');
 assert.equal(cold.snapshot().ready,true);
 assert.equal(cold.snapshot().entries[0].rows[0].title,'Recovered Book');
 assert.match(s,/startConnectedCache\(\)\?\.refresh\(force\)/,'Manual Refresh Cloud Library must force shared access revalidation');
 assert.match(s,/sdk\.reload\(active\)/,'Account screen refreshes provider linkage from Firebase before showing connected status');
 active=false;assert.equal(cache.snapshot().entries.length,0,'different account cannot see cached records');assert.equal(attributed().length,0,'Different accounts cannot see previous reader names');
 console.log('PASS: proactive shared-library cache, persisted restart reuse, coalesced requests, permission revocation, scope change, and offline isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
