const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {createReadCache}=require("./readCache");
(async()=>{
 let time=1000,calls=[],head="1",grant="g",revoked=false,versioned=true,delayPayload=false,releasePayload;
 const account={uid:"owner",getIdToken:async()=>"token"};
 const another={uid:"new",getIdToken:async()=>"token"};
 const id="a".repeat(64), cache=createReadCache({now:()=>time});
 const fetch=async(url,opts)=>{
  const req=JSON.parse(opts.body).data;calls.push(req);
  if(delayPayload&&req.action==="homeRow")await new Promise(resolve=>{releasePayload=resolve});
  return {ok:true,json:async()=>({result:req.action==="list"?{
   ...(versioned&&req.sharedSync?{sharedSync:1}:{}),connections:revoked?[]:[{id,direction:"incoming",status:"accepted",collections:["recent","owned"],sync:{head,grant}}]
  }:req.action==="loanList"?{loans:[]}:{books:[{title:"Book "+head}],collections:["owned"]}})};
 };
 class Clock extends Date{static now(){return time}}
 const context=vm.createContext({Date:Clock,fetch,AbortController,console});
 const src=new vm.SourceTextModule(fs.readFileSync("native/sharing.js","utf8"),{context});
 const mocks={
  "../port/readCache":{pageReads:cache},
  "./rules":{loanActions:()=>[],loanClosed:()=>false},
  "./connectionOptions":{shareChoices:[]},
  "./model":{today:()=>""}
 };
 await src.link(spec=>{const e=mocks[spec];if(!e)throw Error("Unexpected import "+spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v)},{context})});await src.evaluate();
 const {readConnection:read,peekSharedShelf:peek,invalidateConnections:invalidate,sharedSliderSources:sliderSources}=src.namespace;
 const row={action:"homeRow",id,kind:"recent",preview:true};
 const by=action=>calls.filter(c=>c.action===action).length;
 assert.equal((await read(account,row)).books[0].title,"Book 1");
 for(let n=0;n<20;n++)await read(account,row);
 assert.equal(by("list"),1);assert.equal(by("homeRow"),1);
 assert.equal(peek(account,row).payload.books[0].title,"Book 1");
 // Slider setup visits reuse the already authorized Home grant rather than
 // fetching the full list of pending invitations and outgoing connections.
 for(let n=0;n<10;n++)assert.equal((await sliderSources(account,{}))[0].id,id);
 assert.equal(by("list"),1);
 const fingerprint=(await sliderSources(account,{}))[0].fingerprint;
 assert.equal((await sliderSources(account,{connectionDrafts:{["incoming:"+id]:{fingerprint,patch:{status:"removed"}}}})).length,0);
 assert.equal(by("list"),1);
 // Expired grant is not displayed before renewal; same server marker means
 // another permission check, not another book collection query.
 time+=90000;assert.equal(peek(account,row),null);
 await read(account,row);assert.equal(by("list"),2);assert.equal(by("homeRow"),1);
 // A changed marker refreshes actual books; a revoked grant never returns cached content.
 time+=90000;head="2";assert.equal((await read(account,row)).books[0].title,"Book 2");assert.equal(by("homeRow"),2);
 time+=90000;revoked=true;await assert.rejects(read(account,row),/Access unavailable/);assert.equal(peek(account,row),null);assert.equal(by("homeRow"),2);
 assert.equal((await sliderSources(account,{})).length,0);
 time+=90000;revoked=false;grant="restored";await read(account,row);assert.equal(by("homeRow"),3);
 await read(another,row);assert.equal(by("homeRow"),4);
 await read(account,{action:"loanList",direction:"lending"});await read(account,{action:"loanList",direction:"lending"});assert.equal(by("loanList"),1);
 invalidate(account);await read(account,row);assert.equal(by("homeRow"),5);
 await read(account,row,undefined,{fresh:true});assert.equal(by("homeRow"),6);
 versioned=false;invalidate(account);await read(account,row);assert.equal(by("homeRow"),7);
 time+=90000;await read(account,row);assert.equal(by("homeRow"),8);
 assert.equal((await sliderSources(account,{}))[0].id,id);
 const lists=by("list");
 await read(account,{action:"list"});
 assert.equal(by("list"),lists+1);
 assert.equal(calls.at(-1).sharedSync,undefined); // full permissions/invitation list remains separate
 // A local grant-only invalidation while a payload is pending must fail closed
 // even when it does not directly invalidate the payload cache.
 invalidate(account);delayPayload=true;
 const waiting=read(account,row);while(!releasePayload)await new Promise(r=>setImmediate(r));
 cache.invalidate(account,"sharedGrants");releasePayload();await assert.rejects(waiting,/sharing permissions/);
 assert.equal(peek(account,row),null);delayPayload=false;
 console.log("PASS Home/slider-picker grant reuse, 20 repeated shared navigations reuse one request, unchanged renewal bypasses book query, change/revoke/restored grant/second account/fresh action/legacy fallback/loan cache.");
})().catch(e=>{console.error(e);process.exitCode=1});
