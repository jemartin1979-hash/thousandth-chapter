"use strict";
const assert=require("node:assert/strict"),{buildSync,transformSync}=require("esbuild");
const React=require("react"),renderer=require("react-test-renderer"),fs=require("node:fs");
const {act}=React;
global.IS_REACT_ACT_ENVIRONMENT=true;
const raw=buildSync({stdin:{contents:'export * from "./native/providerPolicy";export * from "./native/search";export * from "./native/boxLookup";',resolveDir:process.cwd()},platform:"node",packages:"external",bundle:true,write:false}).outputFiles[0].text;
const initial={finna:true,poland:true,wikidata:true,dnb:true,catalog:true,google:true,googleArt:true,open:true,openArt:true,publisherArt:true,otherArt:true,crossref:true,enrich:true};
function fixture(flags){
 const calls=[],m={exports:{}};
 const fake=async(url,options)=>{
  calls.push(url);
  if(url.endsWith("/ttcBookProviders")){
   assert(!options.headers&&!options.body);assert.equal(options.credentials,"omit");
   return {ok:true,json:async()=>({revision:1,flags})};
  }
  if(url.endsWith("/ttcCatalogLookup")){
   const request=JSON.parse(options.body).data;
   if(request.openISBN)assert.deepEqual(Object.keys(request).sort(),["freeVersion","isbn","openISBN"]);
   return {ok:true,json:async()=>({result:{books:request.openISBN?[{isbn:request.isbn,title:"Found",source:"finna",private:"discard",cover:"discard"}]:[]}})};
  }
  return {ok:true,json:async()=>({items:[],docs:[],totalItems:0})};
 };
 new Function("module","exports","require","fetch","globalThis",raw)(m,m.exports,n=>n==="react-native"?{Platform:{OS:"ios"}}:require(n),fake,{fetch:fake});
 return {...m.exports,calls};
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
 await tap("Manual entry only");await tap("Cancel");await tap("TTC catalog only");await tap("Apply");
 assert.equal(requests.length,1);
 await act(async()=>tree.root.findByType("Popup").props.actions.props.children[1].props.onPress());
 assert.equal(requests.length,2);assert.equal(requests[1].revision,1);
 assert(!requests[1].flags.external&&requests[1].flags.catalog);
 await act(async()=>tree.unmount());
 console.log("PASS provider controls, confirmation and cancellation, catalog only, manual mode, independent covers, fail closed, coalescing and expiry");
})().catch(e=>{console.error(e);process.exitCode=1});
