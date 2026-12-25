const assert=require("node:assert/strict");
const {createReadCache}=require("./readCache");
(async()=>{
 let now=1000,calls=0;
 const cache=createReadCache({now:()=>now,maxEntries:3,maxBytes:10000});
 const account={uid:"owner"},other={uid:"other"};
 // A short lease must not evict a valid older result under pressure.
 for(const limits of [{maxEntries:2},{maxBytes:6}]){
  let tick=0;const small=createReadCache({now:()=>tick,...limits});
  let loads=0;
  const get=(key,ttl)=>small.read(account,"fixture",key,async()=>{loads++;return [1]},{ttl});
  await get("valid",90);await get("brief",1);tick++;await get("new",90);
  await get("valid",90);assert.equal(loads,3);
  assert.equal(small.has(account,"fixture","brief"),false);
 }
 const remote=async()=>({rows:[++calls]});
 const read=(user=account,options={})=>cache.read(user,"connections","list",remote,{ttl:90,...options});
 assert.deepEqual(await read(),{rows:[1]});
 // Large cached images must not be serialized again on a hit.
 const large=createReadCache({now:()=>now});
 const photo="x".repeat(200000);
 await large.read(account,"shelf",1,async()=>({books:[{photo,title:"A"}]}),{ttl:90});
 const stringify=JSON.stringify;
 try{
  JSON.stringify=(v,...args)=>{if(v?.books)throw Error("Re-encoded photo");return stringify(v,...args)};
  assert(large.has(account,"shelf",1));
  const hit=large.peek(account,"shelf",1).value;hit.books[0].title="mutated";
  const next=await large.read(account,"shelf",1,()=>{throw Error("Unexpected network")});
  assert.equal(next.books[0].title,"A");assert.equal(next.books[0].photo,photo);
 }finally{JSON.stringify=stringify}
 large.invalidate(account);assert(!large.has(account,"shelf",1));
 console.log("PASS no warm shelf photo serialization, independent nested copies and invalidation");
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
 // Genuine App Check provider transport, monitor-only, exact project/destination.
 const {createFirebaseTransport}=require("./firebaseTransport");
 let network=[],providerCalls=0,metrics=[];
 const transport=createFirebaseTransport({fetcher:async(url,options)=>{network.push({url,options});return {ok:true}},metric:x=>metrics.push(x),waitMs:5,retryMs:20,now:()=>now});
 const url="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/libraryConnections",opts={headers:{Authorization:"Bearer fixture-auth"}};
 await transport.request(url,opts);assert.equal(network.at(-1).options,opts);assert.equal(providerCalls,0);
 let done;transport.setProvider(()=>{providerCalls++;return new Promise(r=>{done=r})});
 const requests=[transport.request(url,opts),transport.request(url,opts),transport.request("https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents:batchGet",opts)];
 await Promise.resolve();assert.equal(providerCalls,1);done("fixture.attestation.token");await Promise.all(requests);
 assert(network.slice(-3).every(x=>x.options.headers["X-Firebase-AppCheck"]==="fixture.attestation.token"&&x.options.headers.Authorization===opts.headers.Authorization&&x.options.redirect==="error"));
 assert.equal(opts.headers["X-Firebase-AppCheck"],undefined);
 for(const out of ["https://openlibrary.org/books/fixture","https://us-central1-thousandth-chapter-dev.cloudfunctions.net.evil.example/match","https://firestore.googleapis.com/v1/projects/thousandth-chapter/databases/(default)/documents/users/a","http://us-central1-thousandth-chapter-dev.cloudfunctions.net/match","https://user@us-central1-thousandth-chapter-dev.cloudfunctions.net/match"]){await transport.request(out,opts);assert.equal(network.at(-1).options,opts);}
 assert.equal(providerCalls,1);
 transport.setProvider(async()=>{throw Error("provider unavailable")});await transport.request(url,opts);assert.equal(network.at(-1).options,opts);assert(metrics.includes("appCheck.tokenUnavailable"));
 transport.setProvider(()=>new Promise(()=>{}));await transport.request(url,opts);assert.equal(network.at(-1).options,opts);
 const stop=new AbortController();stop.abort();const beforeNetwork=network.length;await assert.rejects(transport.request(url,{signal:stop.signal}),{name:"AbortError"});assert.equal(network.length,beforeNetwork);
 console.log("PASS App Check transport: provider coalescing, exact target scope, unchanged auth, monitor fallback and cancellation");
 console.log("PASS cache hits, clone isolation, account isolation, exact expiry, retry, invalidation, parallel consumers and late response safety");
})().catch(e=>{console.error(e);process.exitCode=1});
