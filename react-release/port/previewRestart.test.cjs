const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {createReadCache}=require("./readCache");
(async()=>{
 let time=Date.now(),calls=[],head="1",grant="g",revoked=false,versioned=true,delayPayload=false,releasePayload;
 const account={uid:"owner",getIdToken:async()=>"token"};
 const another={uid:"new",getIdToken:async()=>"token"};
 const id="a".repeat(64), cache=createReadCache({now:()=>time});
 const fetch=async(url,opts)=>{
  const req=JSON.parse(opts.body).data;calls.push(req);
  if(delayPayload&&req.action==="homeRow")await new Promise(resolve=>{releasePayload=resolve});
  return {ok:true,json:async()=>({result:req.action==="list"?{
   ...(versioned&&req.sharedSync?{sharedSync:1}:{}),connections:revoked?[]:[{id,direction:"incoming",status:"accepted",collections:["recent","owned","wishlist","tbr","readHistory","readingStatus"],sync:{head,grant}}]
  }:req.action==="loanList"?{loans:[]}:{books:[{title:"Book "+head,owned:true,cover:"data:image/png;base64,abcd",notes:"private"}],collections:["owned","tbr","wishlist"]}})};
 };
 class Clock extends Date{static now(){return time}}
 const context=vm.createContext({Date:Clock,fetch,AbortController,console});
 const src=new vm.SourceTextModule(fs.readFileSync("native/sharing.js","utf8"),{context});
 const mocks={
  "../port/readCache":{pageReads:cache},
  "../port/activityPolicy":require("./activityPolicy"),
  "../port/firebaseTransport":{firebaseFetch:(...args)=>context.fetch(...args)},
  "./rules":{loanActions:()=>[],loanClosed:()=>false},
  "./connectionOptions":{shareChoices:[]},
  "./model":{today:()=>""}
 };
 await src.link(spec=>{const e=mocks[spec];if(!e)throw Error("Unexpected import "+spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v)},{context})});await src.evaluate();
 const {readConnection:read,peekSharedShelf:peek,invalidateConnections:invalidate,sharedSliderSources:sliderSources,sharedInventoryPreview:inventoryPreview}=src.namespace;
 const {createVault}=require("../native/previewVault");
 const disk=new Map(),random=require("node:crypto").randomBytes,secret=random(32);
 const io={key:async()=>secret,random,slot:async(uid,id,kind)=>{
  const k=uid+id+kind;
  return {read:()=>disk.get(k),write:v=>disk.set(k,v)};
 }};
 async function boot(expected,a={...account}){
  src.namespace.installPreviewVault(createVault(io));
  const start=calls.length;
  const {connections}=await read(a,{action:"list",sharedSync:1});
  const rows=connections.length?await Promise.all([...["recent","wishlist","tbr","reading","finished"].map(kind=>read(a,{action:"homeRow",id,kind,preview:true})),inventoryPreview(a,{...connections[0],canOpen:true})]):[];
  assert.equal(calls.length-start,expected);
  for(const r of rows){
   assert.equal(r.books[0].title,"Book "+head);
   assert.equal(r.books[0].cover,"data:image/png;base64,abcd");
   if(expected===1)assert.equal(r.books[0].notes,undefined);
  }
  return rows;
 }
 await boot(7);assert.equal(disk.size,6);
 assert([...disk.values()].every(s=>!Buffer.from(s,"base64").includes("Book 1")));
 await boot(1);await boot(1);
 disk.set(account.uid+id+"wishlist","corrupt");await boot(2);
 head="2";await boot(7);await boot(1);
 grant="different";await boot(7);
 await boot(7,another);await boot(1);
 revoked=true;assert.equal((await boot(1)).length,0);
 revoked=false;versioned=false;await boot(7);await boot(7);
 const vault=createVault(io);
 let live={sharedSync:1,connections:[{direction:"incoming",status:"accepted",id,collections:["recent"],sync:{grant,head}}],until:Date.now()+30000};
 await assert.rejects(vault.open({uid:account.uid,id,kind:"recent",current:()=>live},async()=>{live=null;return {books:[]}}),/expired/);
 assert.match(fs.readFileSync("native/index.js","utf8"),/installPreviewVault\(require\(".\/previewVault"\).nativeVault\(\)\)/);
 console.log("PASS persistent Home restart and upgrade, 6 sliders, one grant request, zero book fetches, cover restoration, account switch, changed scope, revision, revocation, damaged cache and legacy server");
})().catch(e=>{console.error(e);process.exitCode=1});
