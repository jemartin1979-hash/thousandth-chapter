// Run from the candidate repository root on a network-enabled runner.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),start=src.indexOf('function cleanISBN('),end=src.indexOf('function searchCurrent(');
assert.ok(start>=0 && end>start);
let last=0;
const fetchPublic=async(url,options)=>{
 const u=new URL(url);
 assert.equal(u.origin,'https://openlibrary.org');
 await new Promise(r=>setTimeout(r,Math.max(0,1100-(Date.now()-last))));last=Date.now();
 return fetch(u,{...options,headers:{'User-Agent':'TheThousandthChapter/1.15.0 (support@thethousandthchapter.com)','Accept':'application/json'}});
};
const ctx=vm.createContext({fetch:fetchPublic,URL,URLSearchParams,setTimeout,clearTimeout,AbortController});
vm.runInContext(src.slice(start,end),ctx);
(async()=>{
 for(const [field,value,key] of [['amazon','B00UFWTMUC','/books/OL27736347M'],['goodreads','6383507','/books/OL22853304M']]){
  const result=await ctx.fetchIdentifierEditions({field,value},0);
  const matched=result.rows.find(b=>b.editionKey===key);
  assert.ok(matched,'Open Library did not return the known edition '+key+' for '+field+' '+value+'. Check the public catalog and index.');
  console.log('Verified '+matched.title+' ('+key+'), ISBN '+matched.isbn);
 }
})().catch(err=>{console.error(err.message);process.exitCode=1});
