"use strict";
const assert=require("node:assert/strict"),{buildSync,transformSync}=require("esbuild");
const React=require("react"),renderer=require("react-test-renderer"),fs=require("node:fs");
const {act}=React;
global.IS_REACT_ACT_ENVIRONMENT=true;
const raw=buildSync({stdin:{contents:'export * from "./native/providerPolicy";export * from "./native/search";export * from "./native/boxLookup";',resolveDir:process.cwd()},platform:"node",packages:"external",bundle:true,write:false}).outputFiles[0].text;
const initial={finna:true,poland:true,wikidata:true,dnb:true,catalog:true,google:true,googleArt:true,open:true,openArt:true,publisherArt:true,otherArt:true,crossref:true,enrich:true};
function fixture(flags, row={source:"finna"}){
 const calls=[],budgets=[],m={exports:{}};
 const fake=async(url,options)=>{
  calls.push(url);
  if(url.endsWith("/ttcBookProviders")){
   assert.deepEqual(options.headers,{Accept:"application/json"});assert(!options.body);
   assert.equal(options.method,"GET");assert.equal(options.credentials,"omit");
   assert.equal(options.cache,undefined,"native request must omit the rejected browser-style cache option");
   assert(options.signal instanceof AbortSignal);
   return {ok:true,json:async()=>({revision:1,flags})};
  }
  if(url.endsWith("/ttcCatalogLookup")){
   const request=JSON.parse(options.body).data;
   if(request.openISBN){
    const modern=["isbnio","datacite"].every(k=>typeof flags?.[k]==="boolean");
    assert.deepEqual(Object.keys(request).sort(),["freeVersion","isbn","openISBN",...(modern?["router"]:[])]);
    if(modern)assert.equal(request.router,1);
   }
   return {ok:true,json:async()=>({result:{books:request.openISBN?[{isbn:request.isbn,title:"Found",...row,private:"discard",cover:"discard"}]:[]}})};
  }
  return {ok:true,json:async()=>({items:[],docs:[],totalItems:0})};
 };
 new Function("module","exports","require","fetch","globalThis","setTimeout","document",raw)(m,m.exports,n=>n==="react-native"?{Platform:{OS:"ios"}}:require(n),fake,{fetch:fake},(fn,ms,...args)=>{budgets.push(ms);return setTimeout(fn,ms,...args)},undefined);
 return {...m.exports,calls,budgets};
}
(async()=>{
 const owner={uid:"fixture",getIdToken:async()=>"fake"};
 const id="9780306406157";
 const disabled=Object.fromEntries(Object.keys(initial).map(k=>[k,false]));
 const a=fixture({...initial,google:false,googleArt:false});
 await a.lookupPage(owner,id,"isbn","",{expand:true});
 assert(a.calls.some(u=>u.includes("openlibrary.org")));
 assert(!a.calls.some(u=>u.includes("googleapis.com")||u.includes("books.google")));
 assert(!await a.allowedCover("https://books.googleusercontent.com/books/content?id=x"));
 assert(await a.allowedCover("https://covers.openlibrary.org/b/id/1-L.jpg"));
 const hit=await a.shoppingEdition(owner,id);
 assert.equal(hit.title,"Found");assert(!hit.cover&&!hit.private&&!hit.matchingLinks);
 assert.equal(hit.referenceSource,"finna");
 assert(!await a.allowedCover("https://books.google.co.uk/books/content?id=x"));
 // The new display-only flag cannot enable Open Library metadata, small
 // covers, arbitrary URLs, or older client policy.
 const display=fixture({...initial,open:false,openArt:false,openLibraryCoverDisplay:true});
 const direct="https://covers.openlibrary.org/b/isbn/"+id+"-L.jpg?default=false";
 assert(await display.allowedCover(direct));
 assert(await display.allowedCover("https://covers.openlibrary.org/b/id/1-L.jpg?default=false"));
 assert(await display.allowedCover("https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false"));
 for(const bad of [direct.replace("-L","-S"),direct.replace("?default=false",""),direct+"&other=1","https://covers.openlibrary.org/b/id/1-L.jpg"]){
  assert(!await display.allowedCover(bad));
 }
 await display.lookupPage(owner,id,"isbn","",{expand:true});
 assert(!display.calls.some(url=>url.includes("openlibrary.org")));
 const paused={...initial,google:false,open:false,googleArt:false,openArt:false,publisherArt:false};
 const during=fixture(paused);
 await during.lookupPage(owner,id,"isbn","",{expand:true});
 await during.lookupBoxSet(owner,id,new AbortController().signal);
 await during.shoppingEdition(owner,id);
 assert(!during.calls.some(u=>/openlibrary|googleapis|books.google|penguinrandomhouse/.test(u)));
 assert(during.calls.some(u=>u.includes("ttcCatalogLookup")));
 for(const url of ["https://covers.openlibrary.org/b/id/12-L.jpg","https://images.penguinrandomhouse.com/cover/"+id,"https://books.google.com/books/content?id=1"])assert(!await during.allowedCover(url));
 // Modern routing must be used only when the compatible public projection exists.
 for(const source of ["isbnio","datacite","crossref"]){
  const modern=fixture({...disabled,isbnio:source==="isbnio",datacite:source==="datacite",crossref:source==="crossref"},{source,origin:"loc"});
  const page=await modern.lookupPage(owner,id,"isbn","",{expand:true});
  assert.equal(page.rows.length,1);assert.equal(page.rows[0].referenceSource,source==="isbnio"?"ISBN.io · loc":source);
  assert(!page.rows[0].cover&&!page.rows[0].private);
  assert(modern.calls.some(u=>u.endsWith("/ttcCatalogLookup")));
  assert(modern.budgets.includes(10000),"modern transport must allow the full server deadline");
  assert(!modern.calls.some(u=>/api.crossref.org|isbn.io|api.datacite.org|openlibrary.org|googleapis.com/.test(u)));
 }
 const noRoute=fixture({...disabled,isbnio:false,datacite:false});
 assert((await noRoute.lookupPage(owner,id,"isbn","",{expand:true})).paused);
 assert.equal(noRoute.calls.length,1);
 const wrong=fixture({...disabled,isbnio:true,datacite:false},{source:"isbnio",origin:"loc",isbn:"9780439023481"});
 assert.equal((await wrong.lookupPage(owner,id,"isbn","",{expand:true})).rows.length,0);
 const legacy=fixture({...disabled,finna:true,isbnio:true}); // incomplete modern projection never opts into its new route
 assert.equal((await legacy.lookupPage(owner,id,"isbn","")).rows[0].referenceSource,"finna");
 assert(legacy.budgets.includes(8000)&&!legacy.budgets.includes(10000));
 const shorter=fixture({...disabled,isbnio:true,datacite:false},{source:"isbnio",origin:"loc"});
 assert.equal((await shorter.lookupPage(owner,id,"isbn","",{timeout:3500})).rows.length,1);
 assert(shorter.budgets.includes(3500)&&!shorter.budgets.includes(10000));
 const b=fixture({...disabled,catalog:true});
 await b.lookupPage(owner,id,"isbn","",{expand:true});
 assert.equal(b.calls.length,2);assert(b.calls[1].endsWith("/ttcCatalogLookup"));
 for(const settings of [disabled,{},null]){
  const c=fixture(settings);
  const page=await c.lookupPage(owner,id,"isbn","",{review:true,expand:true});
  assert(page.paused);assert(!page.more&&!page.rows.length);
  await c.lookupBoxSet(owner,id,new AbortController().signal);
  assert(!await c.allowedCover("https://covers.openlibrary.org/b/id/1-L.jpg"));
  assert(!await c.allowedCover("https://images.penguinrandomhouse.com/cover/1"));
  assert(!await c.allowedCover("https://example.invalid/x"));
  assert(await c.allowedCover("file:///local.jpg"));assert(await c.allowedCover("data:image/jpeg;base64,x"));
  assert.equal(c.calls.length,1);
 }
 let time=0,count=0;
 const cache=a.policyCache(async()=>{if(++count>1)throw Error("offline");return {flags:initial,revision:2}},()=>time);
 await Promise.all(Array.from({length:100},()=>cache.read()));assert.equal(count,1);
 time=20000;assert.deepEqual(await cache.read(),disabled);assert.equal(count,2);
 assert.deepEqual(await cache.read(),disabled);assert.equal(count,2);
 const account={uid:"owner"},requests=[];
 const mocks={react:React,"react-native":{View:"View",ActivityIndicator:"ActivityIndicator"},
 "../native/ui":{Body:"Body",Button:"Button",Card:"Card",Label:"Label",useApp:()=>({account,t:{}})},
 "../native/Popup":{Popup:"Popup"},"../native/Preferences":{Rocker:"Rocker"},"../native/owner":{isBetaOwner:()=>true},
 "./transport":{adminRequest:async(u,endpoint,data)=>{
  assert.equal(u,account);assert.equal(endpoint,"betaAdministration");requests.push(data);
  return {revision:requests.length,flags:data.flags||{...initial,covers:true,external:true,imports:true}};
 }}};
 const m={exports:{}};
 new Function("require","module","exports",transformSync(fs.readFileSync("admin/ProviderControl.jsx","utf8"),{loader:"jsx",format:"cjs"}).code)(n=>mocks[n],m,m.exports);
 let tree;
 await act(async()=>{tree=renderer.create(React.createElement(m.exports.ProviderControl))});
 assert.equal(tree.root.findAllByType("Rocker").length,16);
 const tap=label=>act(async()=>tree.root.findAllByType("Button").find(n=>n.props.children===label).props.onPress());
 await tap("Pause all five");
 for(const item of tree.root.findAllByType("Rocker").filter(x=>/Google Books|Open Library|Penguin Random House/.test(x.props.label)))assert.equal(item.props.on,false);
 await tap("Cancel");
 assert(tree.root.findAllByType("Rocker").every(x=>x.props.on));
 await tap("Manual entry only");await tap("Cancel");await tap("TTC catalog only");await tap("Apply");
 assert.equal(requests.length,1);
 await act(async()=>tree.root.findByType("Popup").props.actions.props.children[1].props.onPress());
 assert.equal(requests.length,2);assert.equal(requests[1].revision,1);
 assert(!requests[1].flags.external&&requests[1].flags.catalog);
 await act(async()=>tree.unmount());
 const review={exports:{}},calls=[];
 const reviewDeps={...mocks,"../native/ui":{...mocks["../native/ui"],Field:"Field"},
  "./transport":{adminRequest:async(u,endpoint,data)=>{
   assert.equal(endpoint,"betaAdministration");assert.equal(u,account);calls.push(data);
   return data.action==="reviewLibraryFields"?{matches:[{bookId:"one",title:"Example",isbn:id,revision:"current",fields:["cover"]}]}:{removed:"cover",caseId:data.caseId};
  }}};
 new Function("require","module","exports",transformSync(fs.readFileSync("admin/CopyrightReview.jsx","utf8"),{loader:"jsx",format:"cjs"}).code)(n=>reviewDeps[n],review,review.exports);
 await act(async()=>{tree=renderer.create(React.createElement(review.exports.CopyrightReview,{member:{uid:"reader"}}))});
 const fillField=(i,v)=>act(async()=>tree.root.findAllByType("Field")[i].props.set(v));
 await tap("Copyright Review");assert.equal(calls.length,0);
 await fillField(0,"CASE-1");await fillField(1,id);await tap("Review matching fields");
 await tap("Review Cover image");await tap("Remove this field");assert.equal(calls.length,1);
 await tap("Cancel removal");assert.equal(calls.length,1);
 await tap("Review Cover image");await fillField(0,"REMOVE CASE-1");await tap("Remove this field");
 assert.deepEqual(calls[1],{uid:"reader",action:"removeLibraryField",caseId:"CASE-1",bookId:"one",field:"cover",expected:"current",confirm:"REMOVE CASE-1"});
 await act(async()=>tree.unmount());
 const seen=[],opened=[],browser={open:(...args)=>opened.push(args)},device={OS:"android"};
 let savedNotice=null,policyReads=0;
 const deps={...mocks,"./Popup":{Popup:({actions})=>actions},"./ui":mocks["../native/ui"],"react-native":{Platform:device,Linking:{openURL:url=>opened.push([url])}},
  "./releaseChannel":{betaCandidate:true},"./providerPolicy":{policy:async()=>{policyReads++;return paused}},
  "@react-native-async-storage/async-storage":{getItem:async()=>savedNotice,setItem:async(k,v)=>{seen.push(k);savedNotice=v}}};
 const loadNotice=()=>{const ui={exports:{}};new Function("require","module","exports","window",transformSync(fs.readFileSync("native/LookupNotice.jsx","utf8"),{loader:"jsx",format:"cjs"}).code)(n=>deps[n],ui,ui.exports,browser);return ui.exports};
 let ui=loadNotice();
 await act(async()=>{tree=renderer.create(React.createElement(ui.LookupNotice,{screen:"add"},"camera"))});
 assert(!JSON.stringify(tree.toJSON()).includes("camera"));
 await tap("Remind Me Later");assert.equal(seen.length,0);assert.equal(tree.toJSON(),"camera");
 const readsAfterDismiss=policyReads;
 const screen=async name=>act(async()=>tree.update(React.createElement(ui.LookupNotice,{screen:name},"content")));
 for(const name of ["shopping","add","metadata","editor"]){await screen(name);assert.equal(tree.toJSON(),"content");}
 assert.equal(policyReads,readsAfterDismiss,"dismissal must suppress checks on later screens in the same app session");
 await act(async()=>tree.unmount());
 ui=loadNotice(); // a new app process, with no persisted acknowledgement
 await act(async()=>{tree=renderer.create(React.createElement(ui.LookupNotice,{screen:"add"},"camera"))});
 assert.equal(tree.root.findAllByType("Button").length,2);
 await tap("Don’t Show Again");assert.deepEqual(seen,[ui.LOOKUP_NOTICE_KEY]);assert.equal(savedNotice,"seen");
 await screen("editor");assert.equal(tree.toJSON(),"content");
 await act(async()=>tree.unmount());
 ui=loadNotice(); // persistent dismissal (including existing saved choices)
 await act(async()=>{tree=renderer.create(React.createElement(ui.LookupNotice,{screen:"add"},"camera"))});
 assert.equal(tree.toJSON(),"camera");assert.equal(seen.length,1);
 // A single shared session cannot display two notices simultaneously.
 const session=ui.createLookupNoticeSession({getItem:async()=>null,setItem:async()=>{}},async()=>paused);
 assert.deepEqual(await Promise.all([session.check(),session.check()]),[true,true]);
 const one={},two={};assert(session.claim(one));assert(!session.claim(two));session.release(one);assert(session.claim(two));
 await session.dismiss(false);assert(!session.claim(one));assert.equal(await session.check(),false);
 console.log("PASS lookup notice: one per app session, Remind Me Later, durable Don't Show Again, concurrent claim and new process");
 await act(async()=>tree.update(React.createElement(ui.OnlineBookSearch,{query:"A & B",notes:"private"})));
 assert.equal(opened.length,0);
 for(device.OS of ["ios","android","web"])await tap("Find Book Info Online");
 assert.equal(opened.length,3);assert(opened.every(x=>x[0]==="https://duckduckgo.com/?q=book%20A%20%26%20B"));
 assert.equal(opened[2][2],"noopener,noreferrer");
 await act(async()=>tree.unmount());
 console.log("PASS provider controls, confirmation and cancellation, catalog only, manual mode, independent covers, fail closed, coalescing and expiry");
})().catch(e=>{console.error(e);process.exitCode=1});
;(()=>{
 const fs=require("node:fs"),m={exports:{}},React=require("react")
 const ui={Button:"Button",Label:"Label",Card:"Card",Field:"Field"};
 const code=transformSync(fs.readFileSync("admin/ProviderControl.jsx","utf8")+"\nexport {Routing};",{loader:"jsx",format:"cjs"}).code;
 const deps={react:React,"react-native":{View:"View"},"../native/ui":ui,"../native/Preferences":{Rocker:"Rocker"}};
 new Function("require","module","exports",code)(k=>deps[k]||{},m,m.exports);
 let changed;
 const value={freeOnly:true,budget:0,enabled:true,order:["isbnio","datacite"],rules:{isbnio:{daily:5000,commercial:true,cache:true},datacite:{daily:400,commercial:true,cache:true}}};
 const tree=m.exports.Routing;
 assert.equal(typeof tree,"function");
 const fakeReact={...React,useState:()=>["isbnio",()=>{}]};
 const other={exports:{}};
 new Function("require","module","exports",code)(k=>k==="react"?fakeReact:deps[k]||{},other,other.exports);
 const nodes=[];
 function walk(e){if(Array.isArray(e))return e.forEach(walk);if(!e?.props)return;nodes.push(e);walk(e.props.children)}
 walk(other.exports.Routing({value,update:v=>changed=v,usage:{isbnio:{today:2,total:5,hits:3,errors:0}},flags:initial,busy:false}));
 nodes.find(n=>n.props.children==="Down").props.onPress();
 assert.deepEqual(changed.order,["datacite","isbnio"]);
 assert.equal(value.order[0],"isbnio");
 nodes.find(n=>n.props.label==="ISBN.io cache").props.set(false);
 assert.equal(changed.rules.isbnio.cache,false);
 nodes.find(n=>n.type==="Field").props.set("80");
 assert.equal(changed.rules.isbnio.daily,80);
 console.log("PASS Admin routing order, limit and cache edits");
})();


;(()=>{
 const source=transformSync(fs.readFileSync("native/providerPolicy.js","utf8"),{loader:"js",format:"cjs"}).code,m={exports:{}};
 let parsed=0;
 class CountingURL extends URL{constructor(value){parsed++;super(value)}}
 new Function("module","exports","URL",source)(m,m.exports,CountingURL);
 const photo="data:image/jpeg;base64,"+"A".repeat(5000000);
 for(let i=0;i<100;i++){
   assert.equal(m.exports.directOpenLibrary(photo),false);
   assert.equal(m.exports.coverKey(photo),null);
   assert.equal(m.exports.directOpenLibrary("file:///photo.jpg"),false);
   assert.equal(m.exports.directOpenLibrary("https://example.invalid/photo.jpg"),false);
 }
 assert.equal(parsed,0,"large local photos and unrelated URLs must never reach URL parsing");
 assert(m.exports.directOpenLibrary("https://covers.openlibrary.org/b/id/1-L.jpg?default=false"));
 assert(!m.exports.directOpenLibrary("https://covers.openlibrary.org/b/id/1-L.jpg?default=false&extra=1"));
 assert(!m.exports.directOpenLibrary("https://covers.openlibrary.org.evil.invalid/b/id/1-L.jpg?default=false"));
 assert.equal(parsed,0,"direct image validation must not depend on native URL getters");
 assert(m.exports.directOpenLibrary("https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false"));
 assert(!m.exports.directOpenLibrary("https://covers.openlibrary.org/b/olid/OL12W-L.jpg?default=false"));
 assert(!m.exports.directOpenLibrary("https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false\n"));
 assert.equal(m.exports.coverKey("https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false"),"openArt");
 assert.equal(parsed,0);
 console.log("PASS strict direct cover validation bypasses native URL parser, rejects malformed and oversized strings");
})();


// Reproduce the native HTTP-400 request failure and protect the exact verified
// anonymous transport shape, browser no-store semantics and fail-closed grant.
;(async()=>{
 const code=transformSync(fs.readFileSync("native/providerPolicy.js","utf8"),{loader:"js",format:"cjs"}).code;
 const direct="https://covers.openlibrary.org/b/id/8503012-L.jpg?default=false";
 for(const web of [false,true]){
  for(const result of ["valid","http400","malformed","aborted"]){
   const mod={exports:{}},calls=[],timers=[],clears=[];
   let jsonReads=0;
   const fake=async(url,options)=>{
    calls.push({url,options});
    assert.equal(url,"https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders");
    assert.equal(options.method,"GET");assert.equal(options.credentials,"omit");
    assert.deepEqual(options.headers,{Accept:"application/json"});
    assert(!options.body&&!options.headers.Authorization&&!options.headers["X-Firebase-AppCheck"]);
    assert.equal(Object.hasOwn(options,"cache"),web);
    if(web)assert.equal(options.cache,"no-store");
    assert(options.signal instanceof AbortSignal);
    if(result==="aborted"){timers[0].fn();assert(options.signal.aborted);throw Error("Aborted");}
    return {ok:result!=="http400",status:result==="http400"?400:200,json:async()=>{
     jsonReads++;
     if(result==="malformed")return {revision:2,flags:{openLibraryCoverDisplay:true}};
     return {revision:2,flags:{...initial,open:false,openArt:false,openLibraryCoverDisplay:true}};
    }};
   };
   const setTimer=(fn,ms)=>{timers.push({fn,ms});return timers.length;};
   const clearTimer=id=>clears.push(id);
   new Function("module","exports","fetch","document","setTimeout","clearTimeout",code)(mod,mod.exports,fake,web?{}:undefined,setTimer,clearTimer);
   const values=await Promise.all([mod.exports.allowedCover(direct),mod.exports.allowedCover(direct)]);
   assert.deepEqual(values,[result==="valid",result==="valid"]);
   assert.equal(calls.length,1);assert.equal(timers.length,1);assert.equal(timers[0].ms,4000);
   assert.deepEqual(clears,[1]);
   if(result==="http400"||result==="aborted")assert.equal(jsonReads,0);
   assert.equal(await mod.exports.allowedCover("https://covers.openlibrary.org/b/id/8503012-M.jpg"),false);
   assert.equal(calls.length,1);
  }
 }
 console.log("PASS native explicit anonymous GET, browser no-store, shared 4s abort, HTTP 400 and malformed policy fail closed");
})().catch(e=>{console.error(e);process.exitCode=1});
