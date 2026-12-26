"use strict";
// Public example searches previously reported by owner. No user data,
// credentials, database writes, or bulk requests; space OL calls >1 second.
const {rowsFrom}=require("../functions/open-library-text");
const {candidate}=require("../functions/catalog-candidates");
const isbn13=x=>candidate({title:"Fixture",author:"Fixture",isbn:x})?.record.isbn||"";
const rich="key,title,author_name,first_publish_year,editions,editions.key,editions.title,editions.isbn,editions.publish_date,editions.publisher,editions.language";
const lean="key,title,author_name,first_publish_year,language,edition_count";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function fetchPublic(url,label){
 const start=Date.now();
 try{
  const r=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:"error",headers:{"User-Agent":"The Thousandth Chapter (support@thethousandthchapter.com)","Accept":"application/json"}});
  const raw=await r.text();
  console.log(JSON.stringify({label,http:r.status,ms:Date.now()-start,bytes:raw.length,retryAfter:r.headers.get("retry-after")}));
  if(r.ok)return JSON.parse(raw);
 }catch(e){console.log(JSON.stringify({label,ms:Date.now()-start,error:e.name}));}
 return null;
}
(async()=>{
 const p=await fetchPublic("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders","Live policy");
 console.log(JSON.stringify({revision:p?.revision,flags:p?.flags}));
 for(const [label,params,fields] of [
  ["Current author: Danielle Steel",{author:"Danielle Steel"},rich],
  ["Light author: Danielle Steel",{author:"Danielle Steel",lang:"en"},lean],
  ["Current Auto: Colleen Hoover",{q:"Colleen Hoover"},rich],
  ["Current title: It Ends with Us",{title:"It Ends with Us"},rich],
 ]){
  const body=await fetchPublic("https://openlibrary.org/search.json?"+new URLSearchParams({...params,fields,limit:"20",offset:"0"}),label);
  if(body&&Array.isArray(body.docs)){
   const parsed=rowsFrom(body,isbn13,params.author);
   console.log(JSON.stringify({label,total:body.numFound??body.num_found,works:body.docs.length,parsed:parsed.length,exactISBNs:parsed.filter(b=>b.isbn).length,withEdition:parsed.filter(b=>b.editionKey).length,sample:body.docs.slice(0,5).map(d=>({title:d.title,author:d.author_name,editionTitle:d.editions?.docs?.[0]?.title,editions:d.editions?.numFound,isbnCount:d.editions?.docs?.[0]?.isbn?.length,language:d.editions?.docs?.[0]?.language}))}));
  }
  await wait(1200);
 }
})().catch(e=>{console.error(e.name);process.exitCode=1});
