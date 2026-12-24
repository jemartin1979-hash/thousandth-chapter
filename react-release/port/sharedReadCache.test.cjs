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
   ...(versioned&&req.sharedSync?{sharedSync:1}:{}),connections:revoked?[]:[{id,direction:"incoming",status:"accepted",collections:["recent","owned","wishlist","tbr","readHistory","readingStatus"],sync:{head,grant}}]
  }:req.action==="loanList"?{loans:[]}:{books:[{title:"Book "+head}],collections:["owned"]}})};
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
 // Six-hour preview scheduling is separate from LEASE. Content changes are
 // deferred, but a permission change, expired lease, or sign-out is not.
 versioned=true;revoked=false;grant="schedule-grant";head="10";invalidate(account);
 const wish={...row,kind:"wishlist"},base=by("homeRow"),startAt=time;
 assert.equal((await read(account,wish)).books[0].title,"Book 10");
 head="11";time+=90000;
 assert.equal(peek(account,wish),null);
 assert.equal((await read(account,wish)).books[0].title,"Book 10");
 assert.equal(by("homeRow"),base+1);
 time=startAt+6*60*60*1000;
 assert.equal((await read(account,wish)).books[0].title,"Book 11");
 assert.equal(by("homeRow"),base+2);
 time+=6*60*60*1000;
 assert.equal((await read(account,wish)).books[0].title,"Book 11");
 assert.equal(by("homeRow"),base+2,"unchanged version does not re-query books");
 head="12";time+=90000;grant="scope-changed";
 assert.equal((await read(account,wish)).books[0].title,"Book 12");
 time+=90000;revoked=true;await assert.rejects(read(account,wish),/Access unavailable/);
 assert.equal(peek(account,wish),null);
 revoked=false;grant="restored2";time+=90000;await read(account,wish);
 cache.invalidate(account);head="13";time+=90000;
 assert.equal((await read(account,wish)).books[0].title,"Book 13","account cache invalidation cannot resurrect old payload");
 assert.equal((await read(another,wish)).books[0].title,"Book 13");
 console.log("PASS six-hour wishlist preview content reuse, unchanged marker, permission lease expiration, grant change, revocation, account isolation");
 // Inventory was granted alongside TBR and Wishlist, but absent from
 // the slider picker. The preview must select only owned books, reuse the
 // existing view contract and never issue an unsupported homeRow kind.
 const inventoryGrant={id,canOpen:true,collections:["owned","tbr","wishlist"]};
 let inventoryCalls=[];
 const pageRead=async(a,request)=>{
  assert.equal(a,account);inventoryCalls.push(request);
  return {collections:["owned","tbr","wishlist"],books:request.cursor?[{title:"Owned",owned:true,sharedRecordId:"owned"},{title:"Borrowed",owned:true,borrowed:true}]:[{title:"Wish",wishlist:true},{title:"TBR",tbr:true}],nextCursor:request.cursor?null:"page-2"};
 };
 const inventory=await inventoryPreview(account,inventoryGrant,undefined,pageRead);
 assert.deepEqual(Array.from(inventory.books,b=>b.title),["Owned"]);assert.equal(inventory.more,false);
 assert.deepEqual(inventoryCalls.map(r=>[r.action,r.cursor]),[["view",null],["view","page-2"]]);
 await assert.rejects(inventoryPreview(account,{...inventoryGrant,collections:["wishlist","tbr"]},undefined,pageRead),/Access unavailable/);
 assert.equal(inventoryCalls.length,2);
 await assert.rejects(inventoryPreview(account,inventoryGrant,undefined,async()=>({collections:["wishlist","tbr"],books:[{title:"Not authorized",owned:true}]})),/permissions changed/);
 let countPages=0;
 const bounded=await inventoryPreview(account,inventoryGrant,undefined,async()=>({collections:inventoryGrant.collections,books:[{title:"Wish",wishlist:true}],nextCursor:"next-"+(++countPages)}));
 assert.equal(countPages,3);assert.equal(bounded.books.length,0);assert.equal(bounded.more,true);
 console.log("PASS Inventory preview applies exact shared scopes, excludes wishlist-only and borrowed records, denies missing grants, bounds pagination and avoids unsupported Home endpoint");
 // Multi-book removal probes must be batched without skipping active loan checks.
 const loanSource=new vm.SourceTextModule(fs.readFileSync("native/loanDelivery.js","utf8"),{context});
 const loanMocks={"./sharing":{loanDraft:()=>({})},"../port/core":{media:b=>b.format==="Paperback"?"physical":"other"},"./contributorRules":{changesFor:()=>({})}};
 await loanSource.link(spec=>{const e=loanMocks[spec];if(!e)throw Error("Unexpected import "+spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v)},{context})});await loanSource.evaluate();
 const physical=Array.from({length:20},(_,i)=>({id:"book-"+i,owned:true,format:"Paperback"}));
 const before={books:physical},after={books:[]};let probes=[],mode="clear";
 const loan=loanSource.namespace.createLoanDelivery(async(name,payload)=>{
  probes.push(JSON.parse(JSON.stringify(payload)));assert.equal(name,"libraryProfileConnections");
  if(mode==="legacy"&&payload.action==="loanBooksStatus")throw Object.assign(Error("unsupported"),{code:"invalid-argument"});
  if(mode==="denied")throw Object.assign(Error("denied"),{code:"permission-denied"});
  if(payload.action==="loanBookStatus")return {data:{open:false}};
  if(mode==="incomplete")return {data:{statuses:[]}};
  return {data:{statuses:payload.bookIds.map((bookId,i)=>({bookId,open:mode==="open"&&i===5}))}};
 },()=>"unused");
 await loan.checkRemoved(before,{books:physical});assert.equal(probes.length,0);
 await loan.checkRemoved(before,after);assert.equal(probes.length,1);assert.equal(probes[0].action,"loanBooksStatus");assert.equal(probes[0].bookIds.length,20);
 mode="open";await assert.rejects(loan.checkRemoved(before,after),/open borrow/);
 mode="incomplete";await assert.rejects(loan.checkRemoved(before,after),/open borrow/);
 mode="denied";probes=[];await assert.rejects(loan.checkRemoved(before,after),/denied/);assert.equal(probes.length,1);
 mode="legacy";probes=[];await loan.checkRemoved(before,after);assert.equal(probes.length,21);assert(probes.slice(1).every(p=>p.action==="loanBookStatus"));
 // Transport preserves only the explicit legacy invalid-argument signal.
 let invalidations=0,httpStatus=400,callableStatus="INVALID_ARGUMENT";
 context.fetch=async()=>({ok:httpStatus===200,status:httpStatus,json:async()=>httpStatus===200?{result:{statuses:[]}}:{error:{status:callableStatus}}});
 const serviceSrc=new vm.SourceTextModule(fs.readFileSync("native/liveServices.js","utf8"),{context});
 const serviceMocks={"../port/firebaseTransport":{firebaseFetch:(...args)=>context.fetch(...args)},"../port/readCache":{pageReads:cache},"./sharing":{invalidateConnections:()=>invalidations++},"../port/deadline":{deadline:task=>task(new AbortController().signal)},"./feedbackDelivery":{createFeedbackDelivery:()=>{}},"./sharingDelivery":{createSharingDelivery:()=>{}},"react-native":{Platform:{OS:"web"}},"expo-crypto":{randomUUID:()=>""},"./loanDelivery":{createLoanDelivery:()=>{},createContributorDelivery:()=>{}}};
 await serviceSrc.link(spec=>{const ex=serviceMocks[spec];if(!ex)throw Error("Unexpected import "+spec);return new vm.SyntheticModule(Object.keys(ex),function(){for(const [k,v] of Object.entries(ex))this.setExport(k,v)},{context})});await serviceSrc.evaluate();
 const liveAccount={uid:"owner",emailVerified:true,getIdToken:async()=>"token"};
 const remote=serviceSrc.namespace.liveCallable({currentUser:liveAccount},"owner"),payload={action:"loanBooksStatus",bookIds:["book-1","book-2"]};
 await assert.rejects(remote("libraryProfileConnections",payload),error=>error.code==="invalid-argument");
 httpStatus=403;callableStatus="PERMISSION_DENIED";await assert.rejects(remote("libraryProfileConnections",payload),error=>error.code===undefined);
 httpStatus=200;assert.deepEqual(JSON.parse(JSON.stringify(await remote("libraryProfileConnections",payload))),{data:{statuses:[]}});
 assert.equal(invalidations,0,"read-only batch must not invalidate unrelated cached connection data");
 // Web SDK initialization supplies genuine provider tokens only when the
 // registered site key is configured; no debug or synthetic token in shipped code.
 const webContext=vm.createContext({process:{env:{EXPO_PUBLIC_TTC_APP_CHECK_WEB_SITE_KEY:"fixture-public-site-key"}}});
 const web=new vm.SourceTextModule(fs.readFileSync("native/appCheckSetup.web.js","utf8"),{context:webContext});
 let configured=0,tokenProvider;
 class FixtureProvider{constructor(key){assert.equal(key,"fixture-public-site-key")}}
 const webMocks={"firebase/app-check":{ReCaptchaEnterpriseProvider:FixtureProvider,initializeAppCheck:(app,options)=>{assert.equal(app.name,"fixture");assert.equal(options.isTokenAutoRefreshEnabled,true);configured++;return {fixture:true}},getToken:async(instance,refresh)=>{assert(instance.fixture);assert.equal(refresh,false);return {token:"fixture.provider.token"}}},"../port/firebaseTransport":{setAppCheckTokenProvider:p=>{tokenProvider=p}}};
 await web.link(spec=>{const exports=webMocks[spec];assert(exports);return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v)},{context:webContext})});await web.evaluate();
 assert.equal(web.namespace.configureTtcAppCheck({name:"fixture"}),true);assert.equal(configured,1);assert.equal(await tokenProvider(),"fixture.provider.token");
 webContext.process.env.EXPO_PUBLIC_TTC_APP_CHECK_WEB_SITE_KEY="";assert.equal(web.namespace.configureTtcAppCheck({name:"fixture"}),false);assert.equal(configured,1);
 console.log("PASS web App Check provider initialization and no-config monitor compatibility");
 console.log("PASS multi-copy removal: 20 probes coalesced into one, active/invalid/denied status blocks removal, explicit legacy fallback");
 console.log("PASS Home/slider-picker grant reuse, 20 repeated shared navigations reuse one request, unchanged renewal bypasses book query, change/revoke/restored grant/second account/fresh action/legacy fallback/loan cache.");
})().catch(e=>{console.error(e);process.exitCode=1});

