"use strict";
const fs=require("node:fs"),vm=require("node:vm");
const assert=require("node:assert/strict");
const backend=process.env.TTC_TEST_FUNCTIONS;
const online=backend&&require(backend+"/open-library-text"),candidate=backend&&require(backend+"/catalog-candidates").candidate;
const title="Sparrow",author="L.J. Shen",workKey="/works/OL20254232W";
const live=process.argv.includes("--provider");
const docs=new Map(),counts={reads:0,creates:0,sets:0,external:0};
const snapshot=()=>({...counts});
function ref(path){return {
 async get(){counts.reads++;return {data:()=>docs.get(path)}},
 async set(row){counts.sets++;docs.set(path,row)},
 async create(row){if(docs.has(path))throw Object.assign(Error(),{code:6});counts.creates++;docs.set(path,row)}
}}
const db={doc:ref,collection:name=>({doc:id=>ref(name+"/"+id)}),runTransaction:fn=>fn({get:r=>r.get(),set:(r,d)=>r.set(d)})};
// Bibliographic test data from the three public Open Library edition pages.
const entries=[["OL27451781M","9780996135641"],["OL35426667M","9786059817813"],["OL33357740M","9781073380275"]]
 .map(([id,isbn])=>({key:"/books/"+id,title,works:[{key:workKey}],isbn_13:[isbn],physical_format:"paperback"}));
let clock=Date.now();
const data={queryMode:"title-author",query:title,title,author,offset:0};

let authorize=async()=>{};
if(backend){
 const {guarded}=require(backend+"/maintenance");
 const {subscriptionAccessReader}=require(backend+"/subscription-access");
 const {access}=require(backend+"/free-scan-usage").freeScanUsage({db,readAccess:subscriptionAccessReader(db)});
 docs.set("approvedUsers/test",{enabled:true});
 docs.set("subscriptionEntitlements/test",{store:"ttc-beta",environment:"production",source:"billing",revoked:false,plan:"lifetime"});
 authorize=guarded(db,Error,async request=>{
  const approval=await db.doc("approvedUsers/test").get();
  assert(approval.data().enabled);
  assert.equal((await access(request)).mobileLibrary,"premium");
 });
}
const cache=new Map();
const account={uid:"test",getIdToken:async()=>"test"};
const active={catalog:true,audioSilo:true,datacite:false,finna:false,crossref:true,open:false,google:false,routerRevision:2};
const blocked=new Set();
const context=vm.createContext({console,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,require:()=>({allowMetadata:async()=>{}}),fetch:async(url,opts)=>{
 if(!live&&url.includes("audiosilo.app"))return {ok:true,json:async()=>({matches:[]})};
 if(!live)return {ok:true,json:async()=>url.includes('finna.fi')?{records:[]}:url.includes("datacite.org")?{data:[]}:{message:{items:[]}}};
 assert(url.startsWith("https://meta.audiosilo.app/abs/en/search?")||/^https:\/\/api\.(finna\.fi|datacite\.org|crossref\.org)\//.test(url));
 if(blocked.has(url))throw Error("Unavailable");
 const response=await fetch(url,opts);
 if(!response.ok)blocked.add(url);
 console.log(new URL(url).host,response.status);
 if(response.ok&&url.includes("audiosilo.app"))console.log("Audio facts",(await response.clone().json()).matches?.map(m=>[m.title,m.author,m.language,m.asin,m.duration]));
 return response;
}});
const stubs={
 "./providerPolicy":{policy:async()=>active},
 "../port/firebaseTransport":{firebaseFetch:async(_,options)=>{
  const d=JSON.parse(options.body).data;
  await authorize({auth:{uid:"test",token:{email_verified:true}},data:d});
  let result;
  if(d.candidatePage){
    // Replay the two public ISBN matches from the Dec 26 read-only audit.
    counts.reads+=2;
    result={books:entries.slice(0,2).map((e,i)=>({title,author,isbn:e.isbn_13[0],catalogStatus:i?"unverified":"verified"})),nextCursor:null};
  }else if(!backend){
    result={externalText:1,enabled:true,books:(d.editionWork?entries:entries.slice(0,1)).map(e=>({
      title,author,isbn:e.isbn_13[0],workKey,editionKey:e.key,catalogStatus:"external"
    }))};
  }else{
    assert.equal(d.externalText,1);
    clock+=1500;
    result=await online.lookup({db,now:()=>clock,enabledByDefault:true,request:{data:d},fail:(code,msg)=>{throw Error(msg)},
      isbn13:isbn=>candidate({title,author,isbn})?.record.isbn,fetcher:async(url,opts)=>{
        counts.external++;
        if(live){const r=await fetch(url,opts);console.log("Open Library",r.status);return r}
        return {ok:true,json:async()=>d.editionWork?{size:3,entries}:{docs:[{title,key:workKey,author_name:[author]}]}};
      }});
  }
  return {ok:true,json:async()=>({result})};
 }},
 "../port/readCache":{pageReads:{read:async(a,b,c,fn,{signal})=>{
   const k=JSON.stringify([b,c]);if(!cache.has(k))cache.set(k,await fn(signal));return cache.get(k);
 }}},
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

 const {lookupPage,discoverEditions,keepSearchEdition}=m.namespace;
 for(const language of ["tr","tur","Turkish","French Edition","es-MX","ger","spa","/languages/fre",["de","it"]])
   assert.equal(keepSearchEdition({language}),false,String(language));
 for(const language of [undefined,"","unknown","und","mul","English","eng","en-US",["spa","eng"],"English / Spanish","uncertain"])
   assert.equal(keepSearchEdition({language}),true,String(language));
 console.log("PASS known non-English excluded, unknown and English retained");
 const grouping=resolve("./enhancementModel");await grouping.link(name=>resolve(name));await grouping.evaluate();const {editionGroups}=grouping.namespace;
 const ui=fs.readFileSync("native/Add.jsx","utf8");
 const effect=ui.slice(ui.indexOf("  function eligibleForEditions"),ui.indexOf("  async function findMore"));
 const g={key:"sparrow",books:[{title,author}]},p={};
 const check=(open,seen,busy=false,limited=false)=>{
   const hits=[];
   vm.runInNewContext(effect,{React:{useEffect:f=>f()},account,shopping:false,limited,expanded:{},expandedRef:{current:open?{sparrow:"All Formats"}:{}},index:0,
     discoveries:seen?{sparrow:{done:true}}:{},busy,pending:{current:null},page:p,pageRef:{current:p},visibleGroups:[g],findMore:v=>hits.push(v)});
   return hits.length;
 };
 assert.deepEqual([check(false,false),check(true,false),check(true,true),check(true,false,true),check(true,false,false,true)],[0,1,0,0,0]);
 console.log("PASS discovery only on uncached explicit open");
 const signal=new AbortController().signal;
 const page=await lookupPage(account,title,"title-author",author,{expand:true,signal});
 console.log("Title and author",snapshot(),"failed",page.failed);
 const beforeAuto=snapshot();
 const variants=["Sparrow LJ Shen","Sparrow L.J. Shen","sparrow lj shen","Sparrow by LJ Shen","Sparrow BY: L. J. Shen","“Sparrow” (L.J. Shen)","Sparrow/LJ Shen","Sparrow—L.J.Shen","Sparrow, L J Shen","Sparrow: LJ Shen","'Sparrow' by L.J. Shen","L.J. Shen — Sparrow","lj shen sparrow"];
 for(const text of variants){
   const result=await lookupPage(account,text,"auto","",{expand:true,signal});
   assert.deepEqual(result.rows.map(b=>[b.isbn,b.asin,b.format]),page.rows.map(b=>[b.isbn,b.asin,b.format]),text);
   assert.deepEqual(snapshot(),beforeAuto,text);
 }
 const {rankedMatches}=m.namespace;
 const books=[{title:"The Sparrow",author:"Mary Doria Russell"},{title:"Vicious",author:"LJ Shen"},{title:"Sparrow",author:"L.J. Shen",asin:"B012345678"}];
 for(const text of [...variants,"Shen Sparrow LJ"]){
   const hits=rankedMatches(books,text,"auto","","");
   assert.deepEqual(Array.from(hits,h=>h.score),[0,1,2]);
   assert.deepEqual(Array.from(hits,h=>books.indexOf(h.book)),[2,1,0],text);
 }
 assert.equal(rankedMatches(books,"ASIN: b012345678","auto","","")[0].book,books[2]);
 for(const text of ["The Art of War","The Girl by the Lake","It Ends With Us"])assert.equal(resolve("./catalog").namespace.searchTerms(text,"auto","").author,"");
 console.log("PASS Auto",variants.length,"variants, no extra simulated reads",beforeAuto);
 const group=editionGroups(page.rows).find(g=>g.books.some(b=>b.isbn==="9780996135641"));
 assert(group);
 const found=await discoverEditions(account,group,null,signal,editionGroups);
 if(live)assert(!page.failed.includes("crossrefText"),"Crossref lookup failed");
 console.log("Combined unique editions",found.books.length,"simulated reads",counts.reads,"incomplete",found.partial);
 console.log("Formats",found.books.map(b=>b.format||"unknown").join(","));
 console.log("Digital editions",found.books.filter(b=>b.format==="Audiobook"||b.format==="eBook").map(b=>[b.title,b.author,b.format,b.asin,b.referenceSource]));
 console.log("ISBNs",found.books.map(b=>b.isbn).join(","));
 assert.equal(new Set(found.books.filter(b=>b.isbn).map(b=>b.isbn)).size,found.books.filter(b=>b.isbn).length);
 assert(entries.every(e=>found.books.some(b=>b.isbn===e.isbn_13[0])));
 if(backend)assert.equal(counts.reads,16);
 if(!live){
  assert.equal(found.books.length,3);
  const before=snapshot();
  await discoverEditions(account,group,null,signal,editionGroups);
  assert.deepEqual(snapshot(),before);
  const ctl=new AbortController();ctl.abort();
  await assert.rejects(()=>discoverEditions(account,group,null,ctl.signal,editionGroups));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
