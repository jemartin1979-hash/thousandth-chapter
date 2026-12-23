'use strict';
// Public edition identifiers only. No TTC accounts, credentials, paid calls,
// user library data, or production storage. A miss/timeout is not a pass.
const assert=require('node:assert/strict');
const {create}=require('../functions/open-editions');
const {isbn13}=require('../functions/community-catalog');
const headers={'User-Agent':'TheThousandthChapter/1.0 (+https://thethousandthchapter.com/contact)',Accept:'application/json'};
async function json(url){
 const r=await fetch(url,{headers,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000)});
 assert.equal(r.status,200,'Public fixture discovery failed');
 return r.json();
}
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
 const cr=await json('https://api.crossref.org/works?filter=type:book&select=ISBN,title,author,type&rows=20');
 await lookup('crossref',cr.message.items.filter(v=>v.title?.length&&v.author?.length).flatMap(v=>v.ISBN||[]));
 const dc=await json('https://api.datacite.org/dois?query='+encodeURIComponent('types.resourceTypeGeneral:Book AND identifiers.identifierType:ISBN')+'&page%5Bsize%5D=30');
 await lookup('datacite',dc.data.map(v=>v.attributes).filter(v=>v.titles?.length&&v.creators?.length&&v.types?.resourceTypeGeneral==='Book').flatMap(v=>(v.identifiers||[]).filter(i=>/^ISBN(-1[03])?$/i.test(i.identifierType)).map(i=>i.identifier)));
 console.log('PASS: positive public exact ISBN lookup by all three new providers.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
