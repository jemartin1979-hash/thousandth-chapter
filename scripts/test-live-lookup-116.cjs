'use strict';
// Public edition identifiers only. No TTC accounts, credentials, paid calls,
// user library data, or production storage. A miss/timeout is not a pass.
const assert=require('node:assert/strict');
const {create}=require('../functions/open-editions');
const {isbn13}=require('../functions/community-catalog');
async function lookup(source,ids){
 for(const id of [...new Set(ids.map(v=>typeof v==='string'?isbn13(v):null).filter(v=>/^97[89]\d{10}$/.test(v||'')))].slice(0,3)){
  let status=0;
  const query=create({normalize:isbn13,credential:async()=>null,fetcher:async(url,options)=>{
   const r=await fetch(url,options);status=r.status;return r;
  }});
  const result=await query(id,async()=>({flags:{[source]:true},revision:0}),true);
  console.log('Public exact lookup',source,id,status,result.books.length,result.incomplete?'incomplete':'complete');
  if(status===200&&result.books.some(b=>b.isbn===id&&b.title&&b.author&&b.source===source))return;
  await new Promise(r=>setTimeout(r,3200));
 }
 throw Error(source+': no verified positive exact ISBN result');
}
(async()=>{
 await lookup('isbnio',['9781567921236']);
 // Fixed public exact-match fixture verified in diagnostic 51325932226.
 await lookup('crossref',['9789292307622','9789292567903','9780203989913']);
 // Published book ISBNs from Monash University Press, with the first exact
 // alternate identifier verified on the direct DataCite DOI record by
 // diagnostic 51330828774. The mandatory gate uses the real ISBN search
 // endpoint, not the faster DOI record.
 await lookup('datacite',['9780645755442','9780645755411','9780645755435']);
 console.log('PASS: positive public exact ISBN lookup by all three new providers.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
