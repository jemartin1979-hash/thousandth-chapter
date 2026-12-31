"use strict";
const vm=require("node:vm"),fs=require("node:fs"),assert=require("node:assert/strict");
const requests=[],calls=[];
let denyFinna=false,enabled=true,legacy=false,unavailable=false,holdExternal=null,holdCatalog=null,holdISBN=null,duplicateExternal=false,articleTest=false,articleExact=false,combinedTest=false,combinedMissing=false;
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const tick=()=>new Promise(r=>setImmediate(r));
const active={catalog:true,finna:true,crossref:true,open:false,google:false,routerRevision:2};
const account={uid:"fixture",getIdToken:async()=>"fixture"};
const isbn=n=>{const p="978000"+String(n).padStart(6,"0");return p+((10-[...p].reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10)%10)};
const rows=Array.from({length:23},(_,i)=>({isbn:isbn(i),title:"Fixture "+i,author:"Colleen Hoover",format:i<3?"Paperback":"Hardcover",catalogStatus:i<3?"verified":"unverified"}));
// Regression: ordinary full-name suffix, without "by". The fake
// catalog implements the actual title/author prefix contract; the online
// provider only matches a structured title/author query for mixed text.
const novel={title:"Until the Stars Burn Out",author:"Jordan Lynde",language:"English",isbn:isbn(160)};
const foreign={...novel,language:"fr",isbn:isbn(161)};
const unrelated={title:"Le burn out",author:"Philippe Zawieja",isbn:isbn(162)};
const unrelatedFrench={title:"Les burn-out",author:"Rémi Samier, Sylvie Jacques",language:"fr",isbn:isbn(163)};
const duplicateKnownLanguage={...novel,language:"de",isbn:isbn(164)};
const context=vm.createContext({console,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,fetch:async url=>{
 calls.push(url);
 if(url.includes("openlibrary.org/api/books")){if(holdISBN)await holdISBN.promise;return {ok:true,json:async()=>({["ISBN:"+isbn(99)]:{title:"Exact Fixture",authors:[{name:"Example"}],number_of_pages:299}})};}
 if(denyFinna&&url.includes("api.finna.fi"))return {ok:false,status:403};
 if(url.includes("api.finna.fi"))return {ok:true,json:async()=>({records:[{title:"Fixture external Finna",nonPresenterAuthors:[{name:"Hoover, Colleen"}],isbns:[isbn(24)]}],resultCount:1})};
 if(combinedTest&&url.includes("api.crossref.org"))return {ok:true,json:async()=>({message:{items:[unrelated,unrelatedFrench,duplicateKnownLanguage].map(b=>({type:"book",title:[b.title],author:[{name:b.author}],ISBN:[b.isbn],language:b.language})),"total-results":3}})};
 if(url.includes("api.crossref.org"))return {ok:true,json:async()=>({message:{items:[{type:"book",title:["Fixture external Crossref"],author:[{given:"Colleen",family:"Hoover"}],ISBN:[isbn(25)]}],"total-results":1}})};
 throw Error("Unexpected network");
},require:n=>({allowMetadata:async()=>{}})});
const stubs={
 "./providerPolicy":{policy:async()=>active},
 "../port/firebaseTransport":{firebaseFetch:async(_,options)=>{
  const d=JSON.parse(options.body).data;requests.push(d);
  if(d.googleFallback)return {ok:true,json:async()=>({result:{items:[{id:"test",volumeInfo:{title:"Missing",language:"en"}}]}})};
  let result;
  if(combinedTest&&d.candidatePage===1){
   const q=d.query.toLowerCase(),title=(d.title||"").toLowerCase(),author=(d.author||"").toLowerCase();
   const matches=combinedMissing?[]:[novel,foreign].filter(b=>d.queryMode==="auto"?b.title.toLowerCase().startsWith(q)||b.author.toLowerCase().startsWith(q):b.title.toLowerCase().startsWith(title)&&(!author||b.author.toLowerCase()===author));
   result={books:matches,nextCursor:null};
  }else if(combinedTest&&d.externalText===1){
   const structured=d.queryMode==="title-author"&&d.title===novel.title&&d.author===novel.author ||
     d.queryMode==="auto"&&(d.query===novel.title||d.query.includes('title:"until the stars burn out"')&&d.query.includes('author:"jordan lynde"'));
   result={externalText:1,enabled:true,books:combinedMissing||!structured?[]:[{...novel,catalogStatus:"external",editionKey:"/books/OL160M"}],nextOffset:null};
  }else if(articleTest&&d.externalText===1){
   assert.equal(d.query.toLowerCase(),"gifted");assert.equal(d.title.toLowerCase(),"gifted");
   result={externalText:1,enabled:true,books:[{title:"Gifted",author:"Example",isbn:isbn(150),catalogStatus:"external",editionKey:"/books/OL150M",referenceURL:"https://openlibrary.org/books/OL150M"}],nextOffset:null};
  }else if(articleTest&&d.candidatePage===1){
   if(d.title.toLowerCase()==="the gifted")result={books:articleExact?[{title:"The Gifted",author:"Example",isbn:isbn(151)}]:[],nextCursor:null};
   else {assert.equal(d.title.toLowerCase(),"gifted");result={books:[{title:d.cursor?"Gifted Companion":"Gifted",author:"Example",isbn:isbn(d.cursor?152:150)}],nextCursor:d.cursor?null:{phase:2,last:["gifted","fixture"]}};}
  }else if(d.externalText===1){
   if(holdExternal)await holdExternal.promise;
   if(unavailable)throw Error("Unavailable");
   result={externalText:1,enabled,books:enabled?[{title:"Fixture external OL",author:"Colleen Hoover",isbn:isbn(duplicateExternal?0:26),catalogStatus:"external",workKey:"/works/OL1W",referenceURL:"https://openlibrary.org/works/OL1W"}]:[],nextOffset:null};
  }else if(d.candidatePage===1){
   if(holdCatalog)await holdCatalog.promise;
   if(legacy)result={books:d.author?rows.slice(0,3):[]};
   else result={books:d.cursor?rows.slice(20):rows.slice(0,20),nextCursor:d.cursor?null:{phase:1,last:["colleen hoover","fixture"]}};
  }else if(d.isbn===isbn(99))result={books:[{title:"Exact Fixture",author:"Example",isbn:isbn(99)}]};
  else result={books:[]};
  return {ok:true,json:async()=>({result})};
 }},
 "../port/readCache":{pageReads:{read:async(a,b,c,fn,{signal})=>fn(signal)}},
 "./editionCache":{verifiedEditions:{get:()=>null,put:()=>{}}},
 "../port/core":{validISBN:v=>/^97\d{11}$/.test(v),normISBN:v=>v,cleanISBN:v=>v,quarterRating:v=>v},
 "../port/camera/geometry":{detectCoverQuad:()=>null,validQuad:()=>false},"./catalogCoverWire":{approvedCoverData:()=>false},
 "./rules":{known:()=>false},"./model":{today:()=>""},"./ranking":{searchEditionRows:()=>[]}
};
const modules=new Map();
function resolve(name){
 if(modules.has(name))return modules.get(name);
 let m;
 if(stubs[name]){const s=stubs[name];m=new vm.SyntheticModule(Object.keys(s),function(){for(const [k,v] of Object.entries(s))this.setExport(k,v)},{context});}
 else m=new vm.SourceTextModule(fs.readFileSync("native/"+name.replace(/^\.\//,"")+".js","utf8"),{context,identifier:name});
 modules.set(name,m);return m;
}
(async()=>{
 const m=resolve("./search");await m.link(name=>resolve(name));await m.evaluate();
 const {lookupPage}=m.namespace;
 {
 const model=resolve("./enhancementModel");await model.link(name=>resolve(name));await model.evaluate();
 const {rankedEditionGroups}=model.namespace,{resultRanker}=resolve("./catalog").namespace;
 const audio={title:"Sparrow",author:"L.J. Shen",format:"Audiobook",asin:"B01H61QIWY"};
 const print={title:"Sparrow",author:"LJ Shen",format:"Paperback",isbn:"9780996135641"};
 const digital={...print,format:"eBook",isbn:"9781073380275",cover:"ebook-cover"};
 const partial={...audio,title:"Vicious",cover:"other-cover",asin:"B012345678"};
 const blank={...print,title:"Another",isbn:"9786059817813"};
 const rank=resultRanker("Sparrow by L.J. Shen","auto");
 for(const rows of [[audio,print],[print,audio]]){
   assert.equal(rankedEditionGroups(rows,rank)[0].books[0],print);
   const groups=rankedEditionGroups([partial,...rows,digital],rank);
   assert.equal(groups.length,2);assert.equal(groups[0].books[0],digital);assert.equal(groups[0].books.length,3);
   assert.equal(groups[1].books[0],partial);
   assert.equal(audio.cover,undefined);assert.equal(print.cover,undefined);
 }
 assert.equal(rankedEditionGroups([digital,print],rank,[],()=>false)[0].books[0],print);
 assert.equal(rankedEditionGroups([partial,audio],rank)[0].books[0],audio);
 assert.equal(rankedEditionGroups([blank,partial],resultRanker("LJ Shen","author"))[0].books[0],partial);
 assert.equal(rankedEditionGroups([audio,print],resultRanker(audio.asin,"auto"))[0].books[0],audio);
 const fixed=rankedEditionGroups([blank],rank)[0].key;
 assert.equal(rankedEditionGroups([blank,digital],rank,[fixed])[0].key,fixed);
 console.log("PASS full matches before partials, covered editions, stable groups, exact ASIN and prior pages");
 }
 const {finnaText,crossrefText}=modules.get("./openTextSearch").namespace;
 const needle={title:"Fixture",author:"Example Writer"};
 const recording={...needle,language:"en",asin:"B000000123",narrator:"Actor",duration:563,cover:"ignored",description:"ignored"};
 const audio=await modules.get("./openTextSearch").namespace.audioSiloText(needle,0,async url=>{
   assert.equal(new URL(url).hostname,"meta.audiosilo.app");
   return {matches:[recording,{...recording,author:"Someone Else"},{...recording,language:"fr"},{...recording,asin:""}]};
 });
 assert.equal(audio.rows.length,1);
 assert.equal(audio.rows[0].durationMinutes,"563");
 assert.equal(audio.rows[0].format,"Audiobook");
 assert(!("description" in audio.rows[0]||"cover" in audio.rows[0]));
 const dc=await modules.get("./openTextSearch").namespace.dataciteText(needle,0,async url=>{
   assert.equal(new URL(url).hostname,"api.datacite.org");
   return {data:["Audio Book","eBook","Music","audiobook","ebook"].map((resourceType,i)=>({attributes:{
     language:i===3?"de":"eng",types:{resourceType},titles:[{title:needle.title}],creators:[{name:needle.author}],
     identifiers:(i===4?[30,31]:[30+i]).map(n=>({identifierType:"ISBN",identifier:isbn(n)}))
   }}))};
 });
 assert.deepEqual(Array.from(dc.rows,b=>b.format),["Audiobook","eBook"]);
 const f=await finnaText(needle,0,async url=>{
  assert(new URL(url).searchParams.getAll("field[]").includes("formats"));
  return {records:["1/Book/EBook/","1/Sound/AudioBook/","1/Sound/MusicRecording/"].map(value=>({
    title:needle.title,nonPresenterAuthors:[{name:needle.author}],formats:[{value}]}))};
 });
 assert.deepEqual(Array.from(f.rows,b=>b.format),["eBook","Audiobook"]);
 const electronic=await crossrefText(needle,0,async()=>({message:{items:[{type:"book",title:[needle.title],author:[{name:needle.author}],
    ISBN:[isbn(20),isbn(21)],"isbn-type":[{type:"print",value:isbn(20)},{type:"electronic",value:isbn(21)}]}]}}));
 assert.equal(electronic.rows.length,2);
 assert.equal(electronic.rows.find(b=>b.isbn===isbn(21)).format,"eBook");
 assert(!electronic.rows.find(b=>b.isbn===isbn(20)).format);
 console.log("PASS spoken and electronic editions, distinct print ISBN and music exclusion");
 const {mergeSearchBooks,sortSearchRows,searchTerms}=modules.get("./catalog").namespace;
 const repeated=Array.from({length:4},(_,i)=>({title:"Same Title",author:"Colleen Hoover",isbn:isbn(100+i),referenceSource:"TTC Catalog"}));
 const other={title:"Different Title",author:"Colleen Hoover",isbn:isbn(104),referenceSource:"Open Library"};
 const ranked=sortSearchRows([...repeated,other],{...searchTerms("Colleen Hoover","author",""),q:"Colleen Hoover",mode:"author"});
 assert.equal(ranked[1].title,"Different Title");assert.equal(ranked.length,5);
 const workOnly={title:"Sparrow",author:"L.J. Shen",workKey:"/works/OL999W"};
 const separate=[];
 mergeSearchBooks(separate,["Paperback","Hardcover","eBook"].map(format=>({...workOnly,format})));
 assert.equal(separate.length,3);
 const special=[];
 mergeSearchBooks(special,["OwlCrate","LitJoy"].map(edition=>({title:"Sparrow",author:"L.J. Shen",edition,format:"Hardcover"})));
 assert.equal(special.length,2);
 const sameWork=[{title:"Fixture",author:"Colleen Hoover",workKey:"/works/OL1W",editionKey:"/books/OL12M",isbn:isbn(110)}];
 mergeSearchBooks(sameWork,[{title:"Fixture",author:"Colleen Hoover",workKey:"/works/OL1W",editionKey:"/books/OL13M"}]);
 assert.equal(sameWork.length,2,"the same work is not necessarily the same edition");
 const expanded=await lookupPage(account,"Colleen Hoover","auto","",{expand:true,skipCatalog:true});
 assert(expanded.rows.some(b=>b.referenceSource?.startsWith("TTC Catalog")),"continuing a text search must not exclude TTC");
 assert(expanded.rows.some(b=>b.referenceSource==="Open Library"));
 for(const mode of ["author","auto"]){
  const first=await lookupPage(account,"Colleen Hoover",mode,"",{expand:true});
  assert(first.rows.some(b=>b.catalogStatus==="unverified"&&!b.matchingLinks));
  assert(first.rows.some(b=>b.referenceSource==="Open Library"&&!b.matchingLinks));
  assert(first.rows.some(b=>b.referenceSource.startsWith("Finna")));
  assert(first.rows.some(b=>b.referenceSource==="Crossref"));
  const next=await lookupPage(account,"Colleen Hoover",mode,"",{expand:true,previous:first,visible:10});
  assert.equal(next.rows.filter(b=>b.referenceSource?.startsWith("TTC Catalog")).length,23);
  assert(requests.some(d=>d.queryMode===mode&&d.externalText===1));
 }
 // A slow provider cannot keep the fast sources off screen.
 let done=false;const partials=[],beforeCalls=requests.length,beforePublic=calls.length;
 holdExternal=deferred();
 const ongoing=lookupPage(account,"Colleen Hoover","author","",{expand:true,onProgress:p=>partials.push(p),visibleLimit:10}).then(p=>{done=true;return p});
 await tick();assert(partials.length>0,"TTC or public results appear before Open Library completes");assert(!done);
 const prefix=Array.from(partials.at(-1).rows.slice(0,10),b=>b.isbn);
 const firstSnapshot=JSON.stringify(partials[0]);holdExternal.resolve();holdExternal=null;
 const streamed=await ongoing;
 assert(streamed.rows.some(b=>b.referenceSource==="Open Library"));
 assert.deepEqual(Array.from(streamed.rows.slice(0,prefix.length),b=>b.isbn),prefix,"visible rows retain their positions");
 assert.equal(JSON.stringify(partials[0]),firstSnapshot,"later merges cannot mutate earlier snapshots");
 assert.equal(requests.length-beforeCalls,2,"one TTC query and one external callable, not repeat reads");
 assert.equal(calls.length-beforePublic,2,"one call per permitted public source");
 // If an external edition appears first, a verified TTC record upgrades
 // its metadata in place and does not duplicate it.
 holdCatalog=deferred();duplicateExternal=true;
 const late=[],pending=lookupPage(account,"Colleen Hoover","author","",{expand:true,onProgress:p=>late.push(p),visibleLimit:10});
 await tick();const firstExternal=late.at(-1).rows.findIndex(b=>b.isbn===isbn(0));assert(firstExternal>=0);
 holdCatalog.resolve();holdCatalog=null;
 const upgraded=await pending;duplicateExternal=false;
 assert.equal(upgraded.rows[firstExternal].title,"Fixture 0");
 assert.equal(upgraded.rows[firstExternal].catalogStatus,"verified");
 assert.equal(upgraded.rows.filter(b=>b.isbn===isbn(0)).length,1);
 // Cancel or begin a new search: a late old provider may not publish results.
 holdExternal=deferred();const ac=new AbortController(),cancelled=[];
 const canceled=lookupPage(account,"Colleen Hoover","author","",{expand:true,signal:ac.signal,onProgress:p=>cancelled.push(p)});
 await tick();assert(cancelled.length>0);const settledCount=cancelled.length;
 ac.abort();await assert.rejects(canceled,/Search cancelled/);holdExternal.resolve();holdExternal=null;
 await tick();assert.equal(cancelled.length,settledCount);
 enabled=false;legacy=true;
 const old=await lookupPage(account,"Colleen Hoover","auto","",{expand:true});
 assert(old.rows.some(b=>b.referenceSource==="TTC Catalog"));
 assert(!old.rows.some(b=>b.referenceSource==="Open Library"));
 unavailable=true;
 const fail=await lookupPage(account,"Colleen Hoover","author","",{expand:true});
 assert(fail.failed.includes("openLibraryText"));
 assert(fail.rows.some(b=>b.referenceSource==="Crossref"));
 assert(calls.every(u=>!/googleapis|openlibrary\.org/.test(u)));
 // Exact manual identifier searches can publish an exact hit while an
 // authorized second source is still in flight, with no new providers.
 active.open=true;holdISBN=deferred();const exactPartials=[];
 let exactDone=false;
 const exact=lookupPage(account,isbn(99),"isbn","",{expand:false,onProgress:p=>exactPartials.push(p)}).then(value=>{exactDone=true;return value});
 await tick();
 assert(!exactDone&&exactPartials.length>0,"an available ISBN match is displayed before all remaining providers");
 assert.equal(exactPartials[0].rows[0].isbn,isbn(99));
 holdISBN.resolve();holdISBN=null;const exactResult=await exact;assert.equal(exactResult.rows.length,1);
 active.open=false;
 // Leading title articles: exact original first; one relaxed TTC
 // request only if empty, one canonical external query, stable pagination.
 articleTest=true;active.finna=false;active.crossref=false;const articleStart=requests.length,articlePartials=[];
 const gift=await lookupPage(account,"The Gifted","title","",{expand:true,onProgress:p=>articlePartials.push(p)});
 assert(gift.rows.some(b=>b.title==="Gifted"));assert(articlePartials.some(p=>p.rows.some(b=>b.title==="Gifted")));
 assert.equal(requests.slice(articleStart).filter(r=>r.candidatePage===1).length,2);
 assert.equal(requests.slice(articleStart).filter(r=>r.externalText===1).length,1);
 assert.equal(gift.cursors.catalogText.articleFallback,1);
 const pageStart=requests.length;
 const moreGift=await lookupPage(account,"The Gifted","title","",{expand:true,previous:gift,visible:1});
 assert(moreGift.rows.some(b=>b.title==="Gifted Companion"));
 assert.equal(requests.slice(pageStart).filter(r=>r.candidatePage===1).length,1);
 assert.equal(requests.slice(pageStart).find(r=>r.candidatePage===1).title,"Gifted");
 articleExact=true;const exactStart=requests.length;
 const theGift=await lookupPage(account,"The Gifted","title","",{expand:true});
 assert(theGift.rows.some(b=>b.title==="The Gifted"));
 assert.equal(requests.slice(exactStart).filter(r=>r.candidatePage===1).length,1);
 console.log("PASS leading article normalization preserves exact matches, bounds fallback and keeps canonical paging; one online request");
 active.finna=true;active.crossref=true;denyFinna=true;articleTest=false;
 const beforeDenial=calls.length;
 const denied=await lookupPage(account,"First Test","title","",{expand:true});
 assert(denied.failed.includes("finnaText"));
 const paused=await lookupPage(account,"Next Test","title","",{expand:true});
 assert(!paused.failed.includes("finnaText"));
 assert.equal(calls.slice(beforeDenial).filter(u=>u.includes("api.finna.fi")).length,1);
 assert.equal(calls.slice(beforeDenial).filter(u=>u.includes("api.crossref.org")).length,2);
 console.log("PASS Finna 403 cooldown isolates the denied endpoint");
 console.log("PASS client Author and Auto return both TTC and external text results; distinct hardcover/paperback ISBNs; legacy Auto fallback; gated Open Library, progressive provider results, stable row order, verified late merge, cancellation, unchanged request counts and unavailable-provider reporting; no legacy provider calls.");
 // All three entry styles must find the same book without a speculative
 // extra Firebase request or a second online source lookup. Strongly
 // relevant unknown language metadata survives, not unrelated titles.
 combinedTest=true;active.finna=false;active.crossref=true;enabled=true;legacy=false;unavailable=false;
 const {textRelevance,autoCatalogPrefix,autoProviderQuery,resultRanker:regressionRank}=modules.get("./catalog").namespace;
 assert.equal(autoCatalogPrefix("Until the Stars Burn Out Jordan Lynde"),novel.title);
 assert.equal(autoCatalogPrefix("Jordan Lynde"),"Jordan Lynde");
 assert(autoProviderQuery(novel.title+" "+novel.author).length<=400);
 assert.equal(regressionRank(novel.title+" "+novel.author)(novel),0);
 const raw=await crossrefText({q:novel.title+" "+novel.author,title:"",author:""},0,async()=>({message:{items:[{type:"book",title:[novel.title],author:[{name:novel.author}],language:"fr",ISBN:[foreign.isbn]}]}}));
 assert.equal(raw.rows[0].language,"fr");
 assert(m.namespace.keepSearchEdition({language:"English"}));
 assert(!m.namespace.keepSearchEdition(raw.rows[0]));
 assert(!textRelevance(novel.title+" "+novel.author)(unrelated));
 assert(textRelevance(novel.title+" "+novel.author)({...novel,language:""}));
 for(const query of [novel.title,novel.title+" by "+novel.author,novel.title+" "+novel.author]){
  const start=requests.length,net=calls.length,progress=[];
  const result=await lookupPage(account,query,"auto","",{expand:true,onProgress:p=>progress.push(p)});
  assert.equal(result.rows[0]?.isbn,novel.isbn,query);
  assert.equal(result.rows.length,1,"known foreign language and weak matches are excluded even from final page");
  assert(progress.length>0&&progress.every(p=>p.rows.every(b=>b.isbn===novel.isbn)),"irrelevant results never flash during progressive search");
  const sent=requests.slice(start);
  assert.equal(sent.filter(r=>r.candidatePage===1).length,1,"one catalog request");
  assert.equal(sent.filter(r=>r.externalText===1).length,1,"one existing online callable");
  assert.equal(calls.slice(net).filter(u=>u.includes("api.crossref.org")).length,1);
 }
 combinedMissing=true;
 const missing=await lookupPage(account, "Unfindable garden journal for fictional reader", "auto","",{expand:true});
 assert.equal(missing.rows.length,0);
 combinedMissing=false;combinedTest=false;
 console.log("PASS three Auto query styles, precise title/name ranking, Crossref language metadata, no weak fallbacks, no added request or pagination loops");
 active.finna=false;active.crossref=false;active.google=true;active.googleFallback=false;enabled=true;legacy=false;unavailable=false;
 const options={expand:true,signal:new AbortController().signal};
 const countGoogle=()=>requests.filter(d=>d.googleFallback).length;
 await lookupPage(account,"Missing","title","",options);
 assert.equal(countGoogle(),0);
 active.googleFallback=true;
 await lookupPage(account,"Fixture 0","title","",options);
 assert.equal(countGoogle(),0,"covered or bare exact title prevents fallback");
 await lookupPage(account,"Fixture external OL","title","",options);
 assert.equal(countGoogle(),0,"wait for external matches");
 const miss=await lookupPage(account,"Missing","title","",options);
 assert.equal(countGoogle(),1);
 assert(miss.rows.some(x=>x.googleVolumeId==="test"));
 assert(requests.some(d=>d.providerSummary?.searches));
 assert(!calls.some(x=>x.includes("google")));
 console.log("PASS disabled, TTC exact, external exact, partial fallback and piggyback reporting");
})().catch(e=>{console.error(e);process.exitCode=1});


