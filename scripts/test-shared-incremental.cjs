'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
const context=vm.createContext({equalCanonical:(a,b)=>JSON.stringify(a)===JSON.stringify(b),sharedRowScope:k=>k});
vm.runInContext(src.slice(src.indexOf('const SHARED_CHECK_MS='),src.indexOf('let connectedCache=null')),context);
(async()=>{
 let time=1e6,allowed=true,online=true,owner=true,disk=null,proof={grant:'G',head:'a',at:1};
 let rows=Array.from({length:700},(_,i)=>({title:'Book '+i,sharedRecordId:String(i),sharedSyncKey:'k'+i,owned:true}));
 let calls=[],writes=0,edits=[],removed=[],reset=false,fail=false,interrupt=false,home=false;
 const call=async d=>{
  calls.push(d);
  if(d.action==='list'){
   if(fail)throw Error('offline');
   assert.equal(d.sharedSync,1);
   return {sharedSync:1,connections:allowed?[{id:'a',direction:'incoming',status:'accepted',collections:['owned','recent'],libraryName:'Test',sync:{...proof}}]:[]};
  }
  if(d.action==='homeRow')return {libraryName:'Test',books:[rows[0]]};
  assert.equal(d.action,'view');assert.equal(d.grant,proof.grant);
  const base={collections:['owned'],grant:proof.grant};
  if(d.after!=null){
   if(interrupt){interrupt=false;allowed=false;cache.signal(true)}
   if(reset)return {reset:true};
   return {...base,delta:true,removed,books:edits};
  }
  const start=Number(d.cursor||0);time+=100;
  return {...base,books:rows.slice(start,start+30),nextCursor:start+30<rows.length?String(start+30):null};
 };
 const create=()=>context.createConnectedCache({call,read:async()=>structuredClone(disk),write:async data=>{writes++;disk=structuredClone(data)},
  active:()=>owner,online:()=>online,now:()=>time,homeRows:()=>home?[{source:'a',kind:'recent'}]:[]});
 let cache=create();const visible=()=>cache.snapshot().entries[0]?.rows||[];
 await Promise.all([cache.refresh(),cache.refresh()]);
 assert.equal(visible().length,700);assert.equal(calls.length,25);assert.equal(writes,1);
 cache=create();calls=[];writes=0;assert.equal(visible().length,0);
 for(let i=0;i<40;i++){time+=15000;await cache.refresh();assert.equal(visible().length,700)}
 assert.equal(calls.length,10);assert.ok(calls.every(d=>d.action==='list'));assert.equal(writes,0);
 calls=[];proof={...proof,head:'b',at:2};edits=[{...rows[649],title:'Changed'}];
 await cache.signal();assert.equal(calls.length,2);assert.equal(calls[1].after,1);
 assert.equal(visible()[649].title,'Changed');assert.equal(writes,1);
 proof={...proof,head:'c',at:3};edits=[];removed=['k649'];time+=61000;
 await cache.refresh();assert.equal(visible().length,699);
 proof={...proof,head:'d',at:4};removed=[];edits=[{...rows[649],title:'Back'}];
 await cache.signal();assert.equal(visible().length,700);
 home=true;calls=[];await cache.refresh();time+=61000;await cache.refresh();
 assert.equal(calls.filter(d=>d.action==='homeRow').length,1);
 proof={...proof,head:'e',at:5};reset=true;calls=[];await cache.signal();
 assert.equal(calls.filter(d=>d.action==='view').length,25);assert.equal(visible().length,700);
 assert.equal(calls.filter(d=>d.action==='homeRow').length,1);
 proof={grant:'new',head:'empty',at:0};rows=rows.slice(0,3);calls=[];
 const renewal=cache.signal(true);assert.equal(visible().length,0);await renewal;
 assert.equal(visible().length,3);assert.equal(calls[1].cursor,null);
 time+=91000;assert.equal(visible().length,0);assert.equal(cache.getHome({source:'a',kind:'recent'}),null);
 fail=true;await cache.refresh();assert.equal(visible().length,0);
 fail=false;await cache.refresh();assert.equal(visible().length,3);
 online=false;assert.equal(visible().length,0);online=true;owner=false;assert.equal(visible().length,0);owner=true;
 proof={...proof,head:'next',at:6};reset=false;interrupt=true;await cache.signal();
 assert.equal(visible().length,0);assert.equal(disk.length,0);
 console.log('PASS shared sync, 700 books, 10 checks, no unchanged pages or rewrites, edits, missed hints, removals, Home, cursor resets, revocation during a fetch');
})().catch(e=>{console.error(e);process.exitCode=1});
