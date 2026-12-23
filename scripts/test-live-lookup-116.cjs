'use strict';
// Public edition identifiers only. No TTC accounts, credentials, paid calls,
// user library data, or production storage. A miss/timeout is not a pass.
const assert=require('node:assert/strict');
const {create}=require('../functions/open-editions');
const {isbn13}=require('../functions/community-catalog');
async function lookup(source,ids){
 for(const id of [...new Set(ids.map(v=>typeof v==='string'?isbn13(v):null).filter(v=>/^97[89]\d{10}$/.test(v||'')))].slice(0,3)){
  let status=0;
  const query=create({normalize:isbn13,fetcher:async(url,options)=>{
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
 // The owner explicitly deferred DataCite after repeated failed live
 // positives. It cannot initiate outbound traffic in this exact candidate.
 const routing=require('../functions/provider-routing');
 const stale=routing.initial();stale.rules.datacite.commercial=true;stale.rules.datacite.daily=5000;
 let calls=0;
 const query=create({normalize:isbn13,fetcher:async()=>{calls++;throw Error('Deferred provider called')}});
 const result=await query('9780645755442',async()=>({flags:{datacite:true},routing:stale,revision:0}),true);
 assert.deepEqual(result,{books:[],incomplete:false});assert.equal(calls,0);
 console.log('PASS: real positives for ISBN.io and Crossref; DataCite DEFERRED, network prohibited.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
