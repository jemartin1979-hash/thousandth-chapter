"use strict";
const assert=require("node:assert/strict");
const {candidate,textPage,candidateEvent}=require("./catalog-candidates");
const online=require("./open-library-text");
const fail=(code,msg)=>{throw Object.assign(Error(msg),{code})};
const isbn=n=>{const p="978000"+String(n).padStart(6,"0");return p+((10-[...p].reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10)%10)};
function fixture(beforeCreate=async()=>{}){
 const maps=new Map(),calls={gets:0,creates:0,sets:0,fetches:0};
 const getMap=name=>{if(!maps.has(name))maps.set(name,new Map());return maps.get(name)};
 const ref=(map,id)=>({get:async()=>{calls.gets++;return {data:()=>map.get(id)}},set:async row=>{calls.sets++;map.set(id,row)},create:async row=>{await beforeCreate(row);if(map.has(id))throw Object.assign(Error("exists"),{code:6});calls.creates++;map.set(id,row)}});
 const db={
  doc(path){const i=path.lastIndexOf("/");return ref(getMap(path.slice(0,i)),path.slice(i+1))},
  collection(name){
   const m=getMap(name);
   const collection={doc:id=>ref(m,id)};
   collection.where=(field,op,bound)=>{
     let rows=[...m.entries()].map(([id,row])=>({id,data:()=>row})).filter(d=>d.data()[field]>=bound),cursor=null,limit=100;
     const query={where:(k,o,v)=>{rows=rows.filter(d=>d.data()[k]<=v);return query},orderBy:()=>query,startAfter:(...v)=>{cursor=v;return query},limit:n=>{limit=n;return query},get:async()=>{
      calls.gets++;
      rows.sort((a,b)=>a.data()[field].localeCompare(b.data()[field])||a.id.localeCompare(b.id));
      if(cursor)rows=rows.filter(d=>d.data()[field]>cursor[0]||d.data()[field]===cursor[0]&&d.id.localeCompare(cursor[1])>0);
      return {docs:rows.slice(0,limit)};
     }};return query;
   };return collection;
  },
  runTransaction:async f=>f({get:r=>r.get(),set:(r,row)=>r.set(row)})
 };
 return {db,calls,getMap};
}
(async()=>{
 const f=fixture(),{db,calls,getMap}=f;
 const event=candidateEvent({db:()=>db,serverTimestamp:()=>1});
 const rows=Array.from({length:23},(_,n)=>({title:"Fixture title "+n,author:"Colleen Hoover",isbn:isbn(n),format:n<3?"Paperback":"Hardcover",cover:"private cover",owner:"private user",rating:5,notes:"private note"}));
 for(let n=0;n<3;n++){const r=candidate(rows[n]);getMap("ttcCatalogEditionsV1").set(r.record.isbn,{...r.record,...{titleKey:r.titleKey,authorKey:r.authorKey}})}
 for(let n=3;n<23;n++)await event({data:{after:{data:()=>rows[n]}}});
 assert.equal(calls.creates,20);
 await event({data:{before:{data:()=>rows[5]},after:{data:()=>({...rows[5],notes:"changed",rating:1,cover:"new"})}}});
 assert.equal(calls.creates,20);
 for(const row of getMap("ttcCatalogCandidatesV1").values())for(const k of ["notes","cover","rating","owner"])assert(!Object.hasOwn(row.record,k));
 for(const mode of ["author","auto"]){
  const data={queryMode:mode,query:"Colleen Hoover",author:mode==="author"?"Colleen Hoover":"",title:""};
  let cursor=null,found=[];
  do{const r=await textPage({db,documentId:()=>"$id",request:{data:{...data,cursor}},publicEdition:r=>r,fail});found.push(...r.books);cursor=r.nextCursor}while(cursor);
  assert.equal(new Set(found.map(b=>b.isbn)).size,23);
  assert.equal(found.slice(0,3).filter(b=>b.catalogStatus==="verified").length,3);
  assert.equal(found.filter(b=>b.format==="Hardcover").length,20);
 }
 // ISBN-less editions are real searchable records, not silently discarded.
 const nonISBN=[
  {title:"No ISBN One",author:"New Fixture Author",format:"eBook",noISBN:true,asin:"B012345678",notes:"private",cover:"private"},
  {title:"No ISBN Two",author:"New Fixture Author",format:"Audiobook",noISBN:true},
  {title:"No ISBN Two",author:"New Fixture Author",format:"Hardcover",noISBN:true},
 ];
 for(const row of nonISBN)await event({data:{after:{data:()=>row}}});
 const provisional=await textPage({db,documentId:()=>"$id",request:{data:{queryMode:"author",author:"New Fixture Author",query:"New Fixture Author"}},publicEdition:r=>r,fail});
 assert.equal(provisional.books.length,3);
 assert(provisional.books.every(b=>!b.isbn&&b.catalogStatus==="unverified"&&!b.notes&&!b.cover));
 assert(provisional.books.some(b=>b.asin==="B012345678"));
 await event({data:{before:{data:()=>nonISBN[0]},after:{data:()=>({...nonISBN[0],notes:"changed",rating:2})}}});
 const priorCreates=calls.creates;
 const query={data:{queryMode:"author",query:"Danielle Steel",author:"Danielle Steel",offset:0}};
 let time=Date.UTC(2026,11,24),response={docs:[{key:"/works/OL123W",title:"Fixture",author_name:["Danielle Steel"],editions:{docs:[{key:"/books/OL123M",isbn:[isbn(100)]},{key:"/books/OL124M",isbn:[isbn(101)]}]}},{key:"/works/OL99W",title:"Unrelated",author_name:["Other Author"]}],numFound:2};
 const fetcher=async (url,options)=>{
  calls.fetches++;
  const u=new URL(url);assert.equal(u.searchParams.get("author"),"Danielle Steel");assert(!u.searchParams.get("fields").includes("cover"));
  assert(options.headers["User-Agent"].includes("support@thethousandthchapter.com"));
  return {ok:true,json:async()=>response};
 };
 const lookup=(request=query)=>online.lookup({db,request,fail,fetcher,now:()=>time,isbn13:v=>/^97\d{11}$/.test(v)?v:""});
 assert.equal((await lookup()).enabled,false);assert.equal(calls.fetches,0);
 await online.setEnabled({db,request:{data:{enabled:true}},fail,now:()=>time});
 const first=await lookup();
 assert.equal(first.books.length,2);assert.equal(first.books[0].catalogStatus,"external");assert(!first.books.some(b=>b.cover||b.rating||b.matchingLinks));
 assert.notEqual(first.books[0].isbn,first.books[1].isbn);
 assert.equal(calls.creates,priorCreates+2,"Fresh external search creates two anonymous ISBN candidates");
 const writes=calls.creates,reads=calls.gets;await lookup();assert.equal(calls.creates,writes);assert.equal(calls.fetches,1);assert.equal(calls.gets,reads,"Warm repeat text search: zero additional gate/cache reads");
 await lookup({data:{...query.data,query:"  DANIELLE   STEEL ",author:"danielle steel"}});
 assert.equal(calls.fetches,1,"Equivalent query uses warm cache");assert.equal(calls.gets,reads,"Equivalent query requires no extra reads");assert.equal(calls.creates,writes,"Equivalent query requires no new candidates");
 await assert.rejects(()=>lookup({data:{...query.data,offset:20}}),{code:"resource-exhausted"});
 time+=1001;
 const beforeConcurrent=calls.gets,setsBeforeConcurrent=calls.sets;
 const [concurrentA,concurrentB]=await Promise.all([lookup({data:{...query.data,offset:20}}),lookup({data:{...query.data,author:"DANIELLE STEEL",offset:20}})]);
 assert.deepEqual(concurrentA,concurrentB);
 assert.equal(calls.fetches,2);assert.equal(calls.creates,writes,"Same ISBN results on another page do not write again");
 assert.equal(calls.gets-beforeConcurrent,2,"Concurrent equivalent requests share one cache read and one rate-limit read");
 assert.equal(calls.sets-setsBeforeConcurrent,2,"Concurrent equivalent requests share one limiter write and one cache write");
 await online.setEnabled({db,request:{data:{enabled:false}},fail,now:()=>time});
 assert.equal((await lookup()).books.length,0);
 const cold=fixture(),newDb=cold.db;
 const coldLookup=()=>online.lookup({db:newDb,request:query,fail,fetcher,now:()=>time,isbn13:v=>v,enabledByDefault:true});
 const [approved,alsoApproved]=await Promise.all([coldLookup(),coldLookup()]);
 assert.deepEqual(approved,alsoApproved);
 assert.equal(cold.calls.gets,3,"Cold concurrent requests share gate, cache and rate-limit reads");
 assert.equal(cold.calls.sets,2,"Cold concurrent requests share limiter and cache writes");
 assert.equal(approved.enabled,true);assert.equal(approved.books.length,2);
 await online.setEnabled({db:newDb,request:{data:{enabled:false}},fail,now:()=>time});
 assert.equal((await online.lookup({db:newDb,request:query,fail,fetcher,now:()=>time,isbn13:v=>v,enabledByDefault:true})).enabled,false);
 const gated=fixture();let releaseFetch,startedFetch;
 const started=new Promise(resolve=>{startedFetch=resolve});
 const delayed=online.lookup({db:gated.db,request:query,fail,now:()=>time,isbn13:v=>v,enabledByDefault:true,fetcher:async()=>{startedFetch();await new Promise(resolve=>{releaseFetch=resolve});return {ok:true,json:async()=>response}}});
 await started;await online.setEnabled({db:gated.db,request:{data:{enabled:false}},fail,now:()=>time});releaseFetch();
 assert.equal((await delayed).enabled,false,"A disabled provider cannot publish an in-flight response");
 assert.equal(gated.calls.creates,0,"No candidates created after provider disable");
 assert.equal(online.rowsFrom({docs:[{key:"/works/OL1W",title:"No ISBN",author_name:["Author"]}]},v=>v)[0].isbn,undefined);
 const auto=online.paramsFor({queryMode:"auto",query:"Colleen Hoover"},fail);
 assert.equal(auto.p.q,"Colleen Hoover");
 const title=online.paramsFor({queryMode:"title",title:"It Ends with Us"},fail);
 assert.equal(title.p.title,"It Ends with Us");
 // A 20-candidate fresh page no longer runs four serial groups of five.
 // Hold every mock create acknowledgment and confirm all 20 started in
 // the one bounded wave, without any additional read or write budget.
 const acknowledgments=[];
 const batching=fixture(()=>new Promise(resolve=>acknowledgments.push(resolve)));
 const batchQuery={data:{queryMode:"author",query:"Batch Fixture",author:"Batch Fixture",offset:0}};
 const batchBody={docs:Array.from({length:20},(_,i)=>({key:"/works/OL"+(100+i)+"W",title:"Batch "+i,author_name:["Batch Fixture"]})),numFound:20};
 const batchResult=online.lookup({db:batching.db,request:batchQuery,fail,now:()=>time,isbn13:v=>v,enabledByDefault:true,fetcher:async()=>{batching.calls.fetches++;return {ok:true,json:async()=>batchBody}}});
 await new Promise(resolve=>setImmediate(resolve));
 const startedCount=acknowledgments.length;
 for(const release of acknowledgments)release();
 if(startedCount!==20)throw Error("Candidate creates started in serial waves: "+startedCount);
 const completeBatch=await batchResult;
 assert.equal(completeBatch.books.length,20);assert.equal(batching.calls.creates,20);
 assert.deepEqual({gets:batching.calls.gets,sets:batching.calls.sets,fetches:batching.calls.fetches},{gets:3,sets:2,fetches:1});
 console.log("PASS one bounded 20-candidate write wave, no additional database operations or external requests.");
 console.log("PASS: TTC 23 distinct editions in Auto and Author (3 verified paperbacks, 20 provisional hardcovers); anonymous candidates; independent Open Library text route default off, separate editions, cache, limit, source attribution; Auto/title/author parameters.");
})().catch(e=>{console.error(e);process.exitCode=1});

