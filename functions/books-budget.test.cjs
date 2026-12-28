const assert=require('node:assert/strict');
const {create,day,reset,fallback}=require('./books-budget');
const {record}=require('./provider-counts');
(async()=>{
 let time=Date.parse('2026-12-28T07:59:58Z'),calls=0;
 const days=new Map();
 const change=async(date,fn)=>{
  if(!days.has(date))days.set(date,{used:0,recent:[],stop:0});
  return fn(days.get(date))
 };
 let error=false;
 const request=async()=>{calls++;return error?{ok:false,status:429,json:async()=>({error:{message:'Daily quota exceeded'}})}:{ok:true,json:async()=>({items:[{}]})}};
 const make=()=>create({change,clock:()=>time,request});
 assert.equal((await fallback({title:'Sparrow'})).disabled,true);
 await change(day(time),s=>s.used=899);
 const clients=Array.from({length:10},make);
 await Promise.all(clients.map(c=>c('test')));
 assert.equal(calls,1);
 assert.equal(reset(time),Date.parse('2026-12-28T08:00:00Z'));
 time+=2000;error=true;
 await clients[0]('test');error=false;
 await Promise.all(clients.map(c=>c('test')));
 assert.equal(calls,2);
 time=reset(time);await clients[0]('test');
 assert.equal(calls,3);
 assert.equal(reset(Date.parse('2026-03-08T08:01Z')),Date.parse('2026-03-09T07:00Z'));
 assert.equal(reset(Date.parse('2026-11-01T07:01Z')),Date.parse('2026-11-02T08:00Z'));
 const broken=create({change:async()=>{throw Error('offline')},request});
 await assert.rejects(()=>broken('test'));assert.equal(calls,3);
 let event;
 record({searches:1,exact:1,fallback:0,title:'private',sources:{catalog:[1,1,1,0],private:[1,1,1,0]}},v=>event=v);
 assert(!event.includes('private'));assert.deepEqual(JSON.parse(event).sources.catalog,[1,1,1,0]);
 console.log('PASS daily reset including DST, cutoff, quota rejection, disabled gate, privacy');
})().catch(e=>{console.error(e);process.exitCode=1});