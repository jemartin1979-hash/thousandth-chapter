const assert=require("node:assert/strict");
function load(file){
 const code=require("esbuild").buildSync({entryPoints:["native/"+file],bundle:true,platform:"node",write:false,packages:"external"}).outputFiles[0].text;
 const mod={exports:{}};new Function("module","exports","require",code)(mod,mod.exports,require);return mod.exports;
}
(async()=>{
 const {access}=load("access.js");
 const verified={uid:"tester-001",email:"tester@example.invalid",emailVerified:true,getIdToken:async()=>"fixture-token"};
 const plan={tier:"premium",mobileLibrary:"premium",canChangeBooks:true,paidThroughMs:null,betaTester:true};
 let calls=[],mode="accepted";
 const original=global.fetch;
 global.fetch=async(url,opts)=>{
  calls.push({url,opts});assert.equal(opts.headers.Authorization,"Bearer fixture-token");
  if(url.includes("/approvedUsers/"))return mode==="unlisted"?{ok:false,status:404}:{ok:true,json:async()=>({fields:{enabled:{booleanValue:mode==="accepted"}}})};
  if(url.endsWith("/claimTesterApproval")){assert.equal(mode,"unlisted");assert.equal(opts.method,"POST");assert.deepEqual(JSON.parse(opts.body),{data:{}});return {ok:true,json:async()=>({result:{status:"unlisted"}})};}
  if(url.includes("/accessRequests/"))return {ok:false,status:404};
  if(url.endsWith("/getSubscriptionAccess"))return {ok:true,json:async()=>({result:plan})};
  throw Error("Unexpected request");
 };
 try{
  await assert.rejects(access(verified,false),/owner/);assert.equal(calls.length,0);
  assert.equal((await access(verified,true)).betaTester,true);assert.equal(calls.length,2);
  assert(calls[0].url.endsWith("/approvedUsers/tester-001"));
  await assert.rejects(access({...verified,emailVerified:false},true),/Verify your email/);
  mode="disabled";await assert.rejects(access(verified,true),/Access disabled/);
  mode="unlisted";await assert.rejects(access(verified,true),/Invitation required/);
  assert.equal(calls.filter(c=>c.url.endsWith("/claimTesterApproval")).length,1);
  assert(!calls.some(c=>c.url.includes("/approvedUsers/other")));
 }finally{global.fetch=original}
 console.log("PASS beta mode admits approved non-owner only; private owner restriction, unverified, suspended and unlisted checks remain enforced");
 const {createLoanDelivery,createContributorDelivery}=load("loanDelivery.js");
 const requests=[];let failure=false,open=false;
 const callable=async(name,payload)=>{requests.push({name,payload});if(failure)throw Error("timeout");return {data:payload.action==="loanBookStatus"?{open}:{status:"ok"}}};
 const loans=createLoanDelivery(callable,()=>"stable-request-id");
 const context={id:"a".repeat(64),collections:["owned"],borrowingAllowed:true};
 const book={loanBookId:"book-b",loanAvailability:"available"};
 failure=true;await assert.rejects(loans.request(context,book),/timeout/);failure=false;await loans.request(context,book);
 assert.equal(requests[0].payload.requestId,requests[1].payload.requestId);
 assert.equal(requests[1].name,"libraryProfileConnections");
 await assert.rejects(loans.request({...context,borrowingAllowed:false},book),/not available/);
 await loans.update({id:"valid-loan",revision:"rev-1",status:"approved"},"lending","loanHandover","2026-12-30",new Date("2026-12-15T12:00:00"));
 assert.equal(requests.at(-1).payload.revision,"rev-1");assert.equal(requests.at(-1).payload.dueDate,"2026-12-30");
 await assert.rejects(loans.update({id:"valid-loan",revision:"rev-1",status:"requested"},"borrowing","loanApprove",""),/Unavailable/);
 open=true;await assert.rejects(loans.checkRemoved({books:[{id:"book-b",format:"Paperback",owned:true}]},{books:[]}),/open borrow/);open=false;
 await loans.checkRemoved({books:[{id:"book-b",format:"Paperback",owned:true}]},{books:[]});
 console.log("PASS live loan request idempotency, scoped revision actions, due-date validation and protected-copy check");
 const edit= createContributorDelivery(callable);
 const refInfo={id:"b".repeat(64),bookId:"book-b",revision:"rev-1"};
 await edit(refInfo,{sharedRevision:"rev-1",sharedBookId:"book-b",title:"Original",format:"Paperback",pages:123},{title:"New",pages:"125",notes:"private",retailValue:1000});
 assert.deepEqual(requests.at(-1).payload.changes,{title:"New",pages:125});
 assert.equal(requests.at(-1).name,"libraryConnections");
 await assert.rejects(edit(refInfo,{sharedRevision:"rev-2",sharedBookId:"book-b",title:"Original"}, {title:"Stale"}),/changed/);
 console.log("PASS live contributor writes use public fields only and reject stale revision");
})().catch(e=>{console.error(e);process.exitCode=1});
