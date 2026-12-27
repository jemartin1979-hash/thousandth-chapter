const assert=require("node:assert/strict");
const online=require("./open-library-text"),{candidate}=require("./catalog-candidates");
const title="Sparrow",author="L.J. Shen",workKey="/works/OL20254232W";
const media=online.rowsFrom({docs:[{key:workKey,title,author_name:[author],editions:{docs:[
 {key:"/books/OL1M",physical_format:"Kindle Edition",identifiers:{amazon:["B000000001"]}},
 {key:"/books/OL2M",physical_format:["Audio CD"]},
 {key:"/books/OL3M",physical_format:"e-book"},
 {key:"/books/OL4M",identifiers:{amazon:["B000000002","B000000003"]}}
]}}]},v=>v,author);
assert.deepEqual(media.map(b=>b.format),["Kindle eBook","Audiobook","eBook",undefined]);
assert.equal(media[0].asin,"B000000001");assert.equal(media[3].asin,undefined);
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
async function query(extra={}){
 return online.lookup({db,now:()=>clock,enabledByDefault:true,request:{data:{...data,...extra}},fail:(code,msg)=>{throw Object.assign(Error(msg),{code})},
 isbn13:isbn=>candidate({title,author,isbn})?.record.isbn,
 fetcher:async(url,opts)=>{
  counts.external++;
  if(live){const res=await fetch(url,opts);console.log("Open Library HTTP",res.status);return res}
  if(url.includes("/search.json"))return {ok:true,json:async()=>({docs:[{key:workKey,title,author_name:[author]}]})};
  assert.equal(url,"https://openlibrary.org"+workKey+"/editions.json?limit=20&offset=0");
  return {ok:true,json:async()=>({size:5,entries:[...entries,entries[0],{...entries[1],works:[{key:"/works/OL1W"}]}]})};
 }});
}
(async()=>{
 const response=await query();
 console.log("title lookup",snapshot(),"results",response.books.length);
 assert(response.books.some(b=>b.workKey===workKey));
 if(live)await new Promise(r=>setTimeout(r,1200));
 clock+=1500;
 const before=snapshot(),found=await query({editionWork:workKey});
 console.log("work lookup",found.books.map(b=>[b.editionKey,b.isbn,b.format]),"additional simulated reads",counts.reads-before.reads,"total",snapshot());
 assert(found.books.length);
 if(!live)assert.deepEqual(found.books.map(b=>b.isbn),entries.map(e=>e.isbn_13[0]));
 const after=snapshot();await query({editionWork:workKey});assert.deepEqual(snapshot(),after);
 assert.equal(counts.reads,5);
 await assert.rejects(()=>query({editionWork:"/works/OL1W"}),{code:"failed-precondition"});
 await assert.rejects(()=>query({editionWork:"../x"}),{code:"invalid-argument"});
 assert.equal(counts.external,2);
 console.log("PASS warm repeat 0 reads, unrelated and invalid requests rejected");
})().catch(e=>{console.error(e.message);process.exitCode=1});
