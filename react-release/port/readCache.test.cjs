const assert=require("node:assert/strict");
const {createReadCache}=require("./readCache");
(async()=>{
 let now=1000,calls=0;
 const cache=createReadCache({now:()=>now,maxEntries:3,maxBytes:10000});
 const account={uid:"owner"},other={uid:"other"};
 const remote=async()=>({rows:[++calls]});
 const read=(user=account,options={})=>cache.read(user,"connections","list",remote,{ttl:90,...options});
 assert.deepEqual(await read(),{rows:[1]});
 const copy=await read();copy.rows[0]=999;
 assert.deepEqual(await read(),{rows:[1]});
 assert.equal(calls,1);
 assert.deepEqual(await read(other),{rows:[2]});
 now=1089;await read();assert.equal(calls,2);
 now=1090;await read();assert.equal(calls,3);
 await read(account,{fresh:true});assert.equal(calls,4);
 cache.invalidate(account,"connections");await read();assert.equal(calls,5);
 // One consumer cancelling must not abort the other waiting for that key.
 let resolve,signals=[];
 const a=new AbortController(),b=new AbortController(),loader=signal=>{signals.push(signal);return new Promise(r=>{resolve=r})};
 const one=cache.read(account,"views","same",loader,{signal:a.signal}),two=cache.read(account,"views","same",loader,{signal:b.signal});
 await Promise.resolve();assert.equal(signals.length,1);a.abort();await assert.rejects(one,/cancelled/);assert(!signals[0].aborted);
 resolve({books:["cached"]});assert.deepEqual(await two,{books:["cached"]});
 // Invalidation fences late network responses.
 let late;
 const pending=cache.read(account,"views","other",()=>new Promise(r=>{late=r}));
 await Promise.resolve();cache.invalidate(account,"views");late({books:["private"]});await assert.rejects(pending,/superseded/);
 assert.equal(cache.peek(account,"views","other"),null);
 let fail=0;
 const bad=()=>{fail++;throw Error("offline")};
 await assert.rejects(cache.read(account,"fail","x",bad),/offline/);
 await assert.rejects(cache.read(account,"fail","x",bad),/offline/);
 assert.equal(fail,2);
 await cache.read(account,"sensitive","x",remote,{ttl:1000,until:now+10});now+=10;
 assert.equal(cache.peek(account,"sensitive","x"),null);
 // An expired caller cannot read a previously valid hot entry or start a new request.
 await cache.read(account,"lease","hot",remote,{ttl:1000});const before=calls;
 await assert.rejects(cache.read(account,"lease","hot",remote,{until:now}),/expired/);
 await assert.rejects(cache.read(account,"lease","new",remote,{until:now}),/expired/);
 assert.equal(calls,before);
 let finishLease;
 const slow=()=>new Promise(r=>{finishLease=r});const deadline=now+5;
 const later=cache.read(account,"lease","pending",slow,{ttl:1000,until:deadline+100});
 const sooner=cache.read(account,"lease","pending",slow,{ttl:1000,until:deadline});
 await Promise.resolve();now=deadline;finishLease({books:["authorized only for longer lease"]});
 await assert.rejects(sooner,/expired/);assert.deepEqual(await later,{books:["authorized only for longer lease"]});
 assert.equal(cache.peek(account,"lease","pending"),null,"coalesced shorter lease bounds cache storage");
 cache.invalidate(account);assert.equal(cache.peek(account,"connections","list"),null);
 assert(cache.peek(other,"connections","list")===null); // its prior lease expired
 console.log("PASS cache hits, clone isolation, account isolation, exact expiry, retry, invalidation, parallel consumers and late response safety");
})().catch(e=>{console.error(e);process.exitCode=1});
