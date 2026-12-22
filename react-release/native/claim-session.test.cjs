"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=name=>fs.readFileSync(path.join(__dirname,name),"utf8");
const delay=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const A={uid:"a",email:"a@example.invalid",emailVerified:true,getIdToken:async()=>"fixture"};
const B={uid:"b",email:"b@example.invalid",emailVerified:true,getIdToken:async()=>"fixture-b"};
async function main(){
 const {createClaimSession,checkClaim}=await import("data:text/javascript;base64,"+Buffer.from(source("claimSession.js")).toString("base64"));
 let user=A,session=createClaimSession(()=>user);
 session.observe(A);
 const run=(service,account=A)=>{const results=[],refreshed=[];const pending=checkClaim({service,account,session,ticket:session.capture(),onRefreshed:u=>refreshed.push(u.uid),onResult:r=>results.push(r)});return {pending,results,refreshed}};
 let called=0;
 let flow=run({refresh:async u=>u,claim:async()=>{called++;return "accepted"}});
 await flow.pending;assert.deepEqual(flow.results,["accepted"]);assert.equal(called,1);
 flow=run({refresh:async u=>({...u,emailVerified:false}),claim:async()=>{throw Error("must not claim")}});
 await flow.pending;assert.deepEqual(flow.results,["verify"]);
 const refresh=delay();flow=run({refresh:()=>refresh.promise,claim:async()=>{throw Error("stale must not claim")}});
 user=B;session.observe(B);refresh.resolve(A);await flow.pending;assert.deepEqual(flow.results,[]);assert.deepEqual(flow.refreshed,[]);
 user=A;session.observe(A);
 const claim=delay();flow=run({refresh:async u=>u,claim:()=>claim.promise});await Promise.resolve();
 user=null;session.observe(null);user=A;session.observe(A);claim.resolve("accepted");await flow.pending;
 assert.deepEqual(flow.results,[],"sign-out then same UID must invalidate claim");
 const late=delay();flow=run({refresh:async u=>u,claim:()=>late.promise});await Promise.resolve();
 user=B;late.resolve("accepted");await flow.pending;assert.deepEqual(flow.results,[],"direct auth switch before observer callback");
 user=A;session.observe(A);
 const emailChange=delay();flow=run({refresh:async u=>u,claim:()=>emailChange.promise});await Promise.resolve();
 user={...A,email:"changed@example.invalid"};session.observe(user);emailChange.resolve("accepted");await flow.pending;assert.deepEqual(flow.results,[]);
 user=A;session.observe(A);
 const unmount=delay();flow=run({refresh:async u=>u,claim:()=>unmount.promise});await Promise.resolve();
 session.close();unmount.resolve("accepted");await flow.pending;assert.deepEqual(flow.results,[]);
 console.log("PASS: claim session verified/unverified, UID switch, sign-out/re-sign-in, observer lag and unmount guards");

 // Execute the real ESM source with explicitly mocked imports and transport.
 // This requires no Firebase account, network call, or external dependencies.
 const seen=[];
 let endpointStatus="accepted", grantStatus=200, enabled=true, subscriptionStatus=200, subscriptionBody={result:{sessionVerified:1}};
 const response=(status,data)=>({ok:status>=200&&status<300,status,json:async()=>data});
 const context=vm.createContext({AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{
  seen.push({url,options});
  assert.equal(options.headers.Authorization,"Bearer fixture");
  if(url.endsWith("/claimTesterApproval")){
   assert.equal(options.method,"POST");assert.deepEqual(JSON.parse(options.body),{data:{}});
   return response(200,{result:{status:endpointStatus}});
  }
  if(url.endsWith("/getSubscriptionAccess")){
   assert.equal(options.method,"POST");assert.deepEqual(JSON.parse(options.body),{data:{freeVersion:2,bookSync:1}});
   return response(subscriptionStatus,subscriptionBody);
  }
  assert(url.endsWith("/approvedUsers/a"));assert.equal(options.method,"GET");
  return response(grantStatus,{fields:{enabled:{booleanValue:enabled}}});
 }});
 const mod=new vm.SourceTextModule(source("access.js"),{context});
 const stubs={"../port/firebaseTransport":{firebaseFetch:(...args)=>context.fetch(...args)},"../port/usage":{count:()=>{}},"../port/deadline":{deadline:fn=>fn()},"./owner":{isBetaOwner:()=>false,matchesOwnerEmail:()=>false},"./plans":{mobileMode:()=>""},"./releaseChannel":{betaCandidate:true,checkIdentity:()=>false}};
 await mod.link(spec=>{const exports=stubs[spec];assert(exports,"unexpected import "+spec);return new vm.SyntheticModule(Object.keys(exports),function(){for(const key of Object.keys(exports))this.setExport(key,exports[key]);},{context});});
 await mod.evaluate();
 const confirm=mod.namespace.confirmClaimApproval;
 for(const test of [
  {endpoint:"accepted",status:200,enabled:true,expected:"accepted",calls:2},
  {endpoint:"accepted",status:200,enabled:false,expected:"suspended",calls:2},
  {endpoint:"accepted",status:200,enabled:undefined,expected:"unavailable",calls:2},
  {endpoint:"accepted",status:404,expected:"unavailable",calls:2},
  {endpoint:"accepted",status:403,expected:"unavailable",calls:2},
  {endpoint:"suspended",status:200,expected:"suspended",calls:1},
  {endpoint:"unlisted",status:200,expected:"unlisted",calls:1},
  {endpoint:"closed",status:200,expected:"closed",calls:1}
 ]){
  endpointStatus=test.endpoint;grantStatus=test.status;enabled=test.enabled;seen.length=0;
  assert.equal(await confirm(A),test.expected);assert.equal(seen.length,test.calls);
  assert(!seen.some(c=>c.url.includes("getSubscriptionAccess")));
 }
 seen.length=0;assert.equal(await confirm({...A,emailVerified:false}),"verify");assert.equal(seen.length,0);
 await assert.rejects(confirm({...A,uid:"a/b"}),/Invalid account/);assert.equal(seen.length,0);
 assert(!seen.some(c=>c.url.includes("getSubscriptionAccess")));
 console.log("PASS: callable plus authoritative grant confirmation, disabled/malformed/missing/denied grant, nonaccepted statuses, invalid identity; no subscription calls");
 const revalidate=mod.namespace.revalidateStartupAccess;
 seen.length=0;assert.equal((await revalidate(A)).sessionVerified,1);assert.equal(seen.length,1);assert(seen[0].url.endsWith("/getSubscriptionAccess"));
 subscriptionBody={result:{}};await assert.rejects(revalidate(A),e=>e.accessDenied===true);
 subscriptionStatus=403;subscriptionBody={error:{details:{sessionDenied:true,status:"suspended"}}};await assert.rejects(revalidate(A),e=>e.accessDenied===true&&e.status==="suspended");
 subscriptionStatus=503;subscriptionBody={error:{}};await assert.rejects(revalidate(A),e=>e.transient===true);
 console.log("PASS: returning access uses a single callable, requires live proof, distinguishes explicit denial and transient outage");
}
main().catch(e=>{console.error(e);process.exitCode=1});
