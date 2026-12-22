'use strict';
const assert=require('node:assert/strict');
const {create,parse}=require('./open-editions');
const {isbn13,readerEdition}=require('./community-catalog');
const id='9780306406157',sample='0-306-40615-2';
const xml='<record><datafield tag="020"><subfield code="a">'+sample+'</subfield></datafield><datafield tag="245"><subfield code="a">This &amp; That /</subfield></datafield><datafield tag="100"><subfield code="a">Writer</subfield></datafield></record>';
for(const source of ['poland','dnb']){
 assert.deepEqual(parse(source,'<collection>'+xml+'</collection>',id,isbn13),{isbn:id,title:'This & That',author:'Writer',source});
 assert.equal(parse(source,xml.replace(sample,'9780141439600'),id,isbn13),null);
 assert.throws(()=>parse(source,'<!DOCTYPE record>'+xml,id,isbn13));
}
const fin=JSON.stringify({records:[{cleanIsbn:sample,title:'Example',authors:{main:'Writer'},images:['private'],description:'skip'}]});
assert.deepEqual(parse('finna',fin,id,isbn13),{title:'Example',author:'Writer',isbn:id,source:'finna'});
const wiki=JSON.stringify({results:{bindings:[{isbn:{value:'978-0-306-40615-7'},title:{value:'Example'}}]}});
assert.equal(parse('wikidata',wiki,id,isbn13).title,'Example');
const original={status:'verified',record:{isbn:id,title:'Example',author:'Writer',publisher:'Example House',cover:'https://books.google.com/books/content?id=X'},sources:{cover:'google',publisher:'google',title:'community'}};
const before=structuredClone(original);
const publicCopy=readerEdition(original,{google:false,googleArt:false});
assert.equal(publicCopy.title,'Example');assert.equal(publicCopy.author,'Writer');assert(!publicCopy.cover&&!publicCopy.publisher);
assert.deepEqual(original,before);assert(readerEdition(original,{google:true,googleArt:true}).cover);
(async()=>{
 const calls=[];
 const fetcher=async(url,options)=>{
  assert(!options.headers.Authorization);assert.equal(options.redirect,'error');
  calls.push(new URL(url).host);
  if(url.includes('finna'))return new Response('',{status:429});
  return new Response(wiki);
 };
 const read=async()=>({flags:{wikidata:true,finna:true,dnb:true,poland:true},revision:1});
 const lookup=create({normalize:isbn13,fetcher});
 await assert.rejects(lookup('invalid',read));assert(!calls.length);
 const many=await Promise.all(Array.from({length:80},()=>lookup(id,read)));
 assert(many.every(v=>v.books[0]?.source==='wikidata'));assert.deepEqual(calls,['api.finna.fi','query.wikidata.org']);
 assert.equal((await lookup(id,read)).books[0].source,'wikidata');assert.equal(calls.length,2);
 assert.equal((await lookup(id,async()=>({flags:{},revision:2}))).books.length,0);
 for(const [isbn,title] of [['9780439023481','The Hunger Games'],['9781619634442','A Court of Thorns and Roses'],['9780593355275','Project Hail Mary']]){
  assert.equal(isbn13(isbn),isbn);
  const sample=JSON.stringify({records:[{isbns:[isbn+' kovakantinen'],title}]});
  assert.equal(parse('finna',sample,isbn,isbn13).title,title);
 }
 const big=create({normalize:isbn13,fetcher:async()=>new Response('x'.repeat(300000))});
 assert.equal((await big(id,async()=>({flags:{finna:true},revision:1}))).incomplete,true);
 console.log('PASS four public metadata parsers, ISBN matching, field provenance projection, cancellation by policy, coalescing, throttling, size cap and fallback');
})().catch(e=>{console.error(e);process.exitCode=1});
