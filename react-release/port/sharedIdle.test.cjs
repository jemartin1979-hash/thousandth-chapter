'use strict';
// Exercise the actual hook's isolated effect against a deterministic clock.
// This is not a device rendering or performance benchmark.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {subscribeInteraction,publishInteraction}=require('./activityPolicy');
const source=fs.readFileSync('native/Discovery.jsx','utf8');
const begin=source.indexOf('export function useSharedRows('),end=source.indexOf('export function SharedShelf()',begin);
assert(begin>=0&&end>begin);
const retention=fs.readFileSync('native/shelfRefresh.js','utf8').replace('export function','function');
const fixture=retention+'\n'+source.slice(begin,end).replace('export function','function');
let now=1000,until=0,count=0,loads=0,revoked=false,seq=0;
const jobs=new Map(),states=[],cleanups=[],account={uid:'fixture'},id='shared',key=id+':wishlist',book={title:'Fixture'};
const listeners=new Set();
let app={currentState:'active',addEventListener(_name,fn){listeners.add(fn);return{remove:()=>listeners.delete(fn)}}};
class Clock extends Date{static now(){return now}}
const context=vm.createContext({
 Date:Clock,AbortController,
 AppState:app,subscribeInteraction,
 setTimeout(fn,ms){const token=++seq;jobs.set(token,{fn,at:now+ms});return token},
 clearTimeout(token){jobs.delete(token)},
 useState(initial){const i=states.length;states.push(typeof initial==='function'?initial():initial);return[states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value}]},
 useEffect(fn){const off=fn();if(off)cleanups.push(off)},
 homeRowSelection:()=>[{source:id,kind:'wishlist'}],
 peekSharedShelf:()=>null,peekSharedGrants:()=>until>now?{connections:revoked?[]:[{id,canOpen:true}],until}:null,previewRows:v=>v,
 approvedRows:(config,links)=>links.length?config.map(row=>({...row,connection:links[0]})):[],
 rowBooks:(_kind,rows)=>rows,
 connectionLease:()=>until,
 invalidateConnections:()=>{},
 readConnection:async(_account,request)=>{
  assert.equal(_account,account);
  if(request.action==='list'){count++;until=now+90000;return {connections:revoked?[]:[{id,canOpen:true}]}}
  loads++;return {books:[book]};
 }
});
vm.runInContext(fixture+'\nuseSharedRows({settings:{}},globalAccount);',Object.assign(context,{globalAccount:account,data:undefined})); // data may omit settings only in mock
const flush=()=>new Promise(r=>setImmediate(r));
function advance(to){
 for(;;){const due=[...jobs.entries()].sort((a,b)=>a[1].at-b[1].at).find(([,x])=>x.at<=to);if(!due)break;now=due[1].at;jobs.delete(due[0]);due[1].fn()}
 now=to;
}
(async()=>{
 await flush();assert.equal(count,1);assert.equal(loads,1);assert.equal(states[0][key].books[0].title,book.title);
 advance(now+90000);await flush();assert.equal(count,1);assert.equal(Object.keys(states[0]).length,0);assert.equal(states[2][0],key);
 advance(now+3600000);await flush();assert.equal(count,1,'one hour idle makes no lease or payload requests');
 publishInteraction({uid:'other'});await flush();assert.equal(count,1);
 publishInteraction(account);await flush();assert.equal(count,2);assert.equal(loads,2);
 for(let i=0;i<30;i++)publishInteraction(account);await flush();assert.equal(count,2);
 advance(now+90000);revoked=true;publishInteraction(account);await flush();assert.equal(count,3);assert.equal(loads,2);assert.equal(Object.keys(states[0]).length,0);
 cleanups.forEach(fn=>fn());advance(now+3600000);publishInteraction(account);await flush();assert.equal(count,3);
 console.log('PASS real shared Home effect: idle 1h zero requests, hide on expiry, renew only on account interaction, denied grant stays hidden, no requests after cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});

