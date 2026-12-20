"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const code=fs.readFileSync(path.join(__dirname,"catalogReviewCovers.js"),"utf8");
 const {createReviewCoverLookup,matchingReviewCover}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
 const isbn="9780553535945",second="9781982146702",third="9780141439600";
 const a={isbn,title:"Example: Book",author:"Example Author",cover:"data:image/jpeg;base64,PRIVATE",owner:"PRIVATE"};
 const duplicate={...a,isbn:"0553535943"};
 const b={isbn:second,title:"The Great Gatsby",author:"F. Scott Fitzgerald"};
 const c={isbn:third,title:"A Tale of Two Cities",author:"Charles Dickens"};
 const source=(record,cover)=>({title:record.title,authors:[{name:record.author}],identifiers:{isbn_13:[record.isbn]},cover:{medium:cover}});
 const publicA="http://covers.openlibrary.org/b/id/123-M.jpg",publicB="https://covers.openlibrary.org/b/id/456-L.jpg";
 let now=1,requests=[];
 const lookup=createReviewCoverLookup(async url=>{
  requests.push(url);
  assert.equal(new URL(url).origin,"https://openlibrary.org");
  assert.equal(new URL(url).searchParams.get("bibkeys"),"ISBN:"+isbn+",ISBN:"+second+",ISBN:"+third);
  assert(!url.includes("PRIVATE"));
  return {["ISBN:"+isbn]:source(a,publicA),["ISBN:"+second]:source(b,publicB),["ISBN:"+third]:source(c,"https://untrusted.example/a.jpg")};
 },()=>now);
 const input=[a,duplicate,b,c,{isbn:"9781234567890",title:"Bad",author:"Invalid"},{isbn:"9780061120084",title:"No Author"}];
 const [r,r2]=await Promise.all([lookup(input),lookup(input)]);
 assert.equal(requests.length,1);assert.deepEqual(r,r2);
 assert.equal(matchingReviewCover(a,r).thumbnail,"https://covers.openlibrary.org/b/id/123-M.jpg?default=false");
 assert.equal(matchingReviewCover(a,r).large,"https://covers.openlibrary.org/b/id/123-L.jpg?default=false");
 assert.equal(matchingReviewCover({...a,title:"example book",author:"EXAMPLE AUTHOR"},r).thumbnail,matchingReviewCover(a,r).thumbnail);
 assert.equal(matchingReviewCover({...a,title:"Different edition title"},r),null);
 assert.equal(matchingReviewCover({...a,author:"Different writer"},r),null);
 assert.equal(matchingReviewCover(c,r),null);
 assert(!JSON.stringify(r).includes("PRIVATE"));
 assert(matchingReviewCover(b,r));
 await lookup(input);assert.equal(requests.length,1);
 now+=6*60*60*1000+1;await lookup(input);assert.equal(requests.length,2);
 let retry=0;
 const flaky=createReviewCoverLookup(async()=>{if(++retry===1)throw Error("network");return {["ISBN:"+isbn]:source(a,publicA)}});
 assert.equal(matchingReviewCover(a,await flaky([a])),null);
 assert(matchingReviewCover(a,await flaky([a])));assert.equal(retry,2);
 for(const bad of [
  {...source(a,publicA),identifiers:{isbn_13:[second]}},
  {...source(a,publicA),authors:[]},
  source(a,"https://covers.openlibrary.org/b/isbn/"+second+"-M.jpg"),
  source(a,"https://covers.openlibrary.org.evil.example/b/id/123-M.jpg"),
  source(a,"https://name@covers.openlibrary.org/b/id/123-M.jpg"),
  source(a,"data:image/png;base64,AABB")
 ]){
  const result=await createReviewCoverLookup(async()=>({["ISBN:"+isbn]:bad}))([a]);
  assert.equal(matchingReviewCover(a,result),null);
 }
 const checksum=createReviewCoverLookup(async url=>{throw Error("Invalid rows must not request "+url)});
 assert.deepEqual(await checksum([{isbn:"9781234567890",title:"x",author:"y"}]),{});
 console.log("PASS catalog reference covers: bounded public lookup, strict identity/ISBN, deduplicated/cached requests, privacy, no unsafe URL, failure/retry");
})().catch(e=>{console.error(e);process.exitCode=1});
