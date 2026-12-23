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
;(async()=>{
 const routing=require('./provider-routing'),r=routing.initial();
 assert(routing.valid(r));assert(!routing.valid({...r,order:r.order.map(()=>r.order[0])}));
 assert(!routing.valid({...r,budget:-1}));assert(!routing.valid({...r,url:'https://example.org'}));
 const claim={excluded:false,reason:null,record:'abc',source:'loc',outliers:[],title:'Safe',contributors:[{name:'Author',role:'A01'}]};
 const record={isbn13:id,valid:true,assigned:true,edition:{title:'Do not take',sources:[{id:'loc',record:'abc',license:'public domain'}]},claims:[claim]};
 const from=v=>parse('isbnio',JSON.stringify(v),id,isbn13);
 assert.deepEqual(from(record),{isbn:id,title:'Safe',author:'Author',source:'isbnio',origin:'loc'});
 for(const changed of [{source:'openlibrary'},{source:'google'},{record:'xyz'},{outliers:['title']},{title:'https://example.org'},{excluded:true},{source:'__proto__'}])assert.equal(from({...record,claims:[{...claim,...changed}]}),null);
 assert.equal(from({...record,isbn13:'9780439023481'}),null);
 assert.equal(from({...record,edition:{sources:[{id:'loc',record:'abc',license:'restricted'}]}}),null);
 const scholarly=JSON.stringify({data:[{attributes:{types:{resourceTypeGeneral:'Book'},titles:[{title:'Sample'}],creators:[{name:'Name'}],identifiers:[{identifierType:'ISBN',identifier:id}]}}]});
 assert.equal(parse('datacite',scholarly,id,isbn13).author,'Name');
 assert.equal(parse('datacite',scholarly,'9780439023481',isbn13),null);
 const cross=JSON.stringify({message:{items:[{type:'book',ISBN:[id],title:['Sample'],author:[{family:'Name'}]}]}});
 assert.equal(parse('crossref',cross,id,isbn13).title,'Sample');
 assert.equal(parse('crossref',cross.replace('"book"','"book-chapter"'),id,isbn13),null);
 let time=1700000000000;const mem=new Map();
 const db={doc:k=>k,runTransaction:f=>f({getAll:async(...keys)=>keys.map(k=>({exists:mem.has(k),data:()=>mem.get(k)})),get:async k=>({data:()=>mem.get(k)}),set:(k,v)=>mem.set(k,v)})};
 const meter=routing.accounting(db,()=>time);
 for(let i=0;i<3;i++){
  const month=await meter.reserve('finna',0,10);assert(month);await meter.finish('finna',month,'error');time+=5000;
 }
 assert.equal(await meter.reserve('finna',0,10),false);
 time+=900001;assert.equal(await meter.reserve('finna',0,3),false);assert(await meter.reserve('finna',0,4));
 time+=86400000;assert(await meter.reserve('finna',0,1));
 let calls=0;
 const read=async()=>({flags:{isbnio:true,datacite:true},routing:r,revision:0});
 const query=create({normalize:isbn13,db,now:()=>time,credential:async()=>'test-credential',fetcher:async(url,o)=>{
  calls++;assert.equal(o.redirect,'error');
  if(url.startsWith('https://isbn.io/')){assert.equal(o.headers.Authorization,'Bearer test-credential');return new Response(JSON.stringify({...record,claims:[{...claim,source:'openlibrary'}]}))}
  assert(!o.headers.Authorization);
  const u=new URL(url);
  assert.equal(u.hostname,'api.datacite.org');
  assert.equal(u.searchParams.get('query'),'identifiers.identifier:'+id);
  assert.equal(u.searchParams.get('resource-type-id'),'book');
  assert.equal(u.searchParams.get('fields[dois]'),'types,titles,creators,identifiers');
  assert.equal(u.searchParams.get('disable-facets'),'true');
  return new Response(scholarly);
 }});
 assert.equal((await query(id,read)).books.length,0);
 assert.equal((await query(id,read,true)).books[0].source,'datacite');
 assert.equal((await query(id,read,true)).books[0].source,'datacite');assert.equal(calls,2);
 assert(!JSON.stringify([...mem]).includes(id));
 console.log('PASS claims, rights, malformed inputs, key isolation, quotas, fallback, cache, legacy support');
})().catch(e=>{console.error(e);process.exitCode=1});

// Regression: an exact scholarly result arriving after the old 2.8s cap
// but before the existing global lookup budget is accepted. The total
// deadline remains the upper bound, including after an earlier provider.
;(async()=>{
 const doc=JSON.stringify({message:{items:[{type:'book',ISBN:[id],title:['Sample'],author:[{family:'Name'}]}]}});
 const read=async()=>({flags:{crossref:true},revision:0});
 const query=create({normalize:isbn13,fetcher:async(url,{signal})=>{
  assert.equal(new URL(url).hostname,'api.crossref.org');
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(resolve,3400);
   signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true});
  });
  assert(!signal.aborted);
  return new Response(doc);
 }});
 const result=await query(id,read,true);
 assert.equal(result.books[0]?.source,'crossref');
 let time=1700000000000;
 const route=require('./provider-routing').initial();
 const readBoth=async()=>({flags:{isbnio:true,crossref:true},routing:route,revision:0});
 const nearDeadline=create({normalize:isbn13,now:()=>time,credential:async()=>null,fetcher:async(url,{signal})=>{
   if(new URL(url).hostname==='isbn.io'){
    time+=5100;return new Response(JSON.stringify({isbn13:id,valid:true,assigned:false}));
   }
   // Only 400ms remains, even though the provider-specific cap is 4800.
   // Keep the short test timer referenced, because AbortSignal.timeout is unref'd.
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Global deadline not enforced')),900);
    signal.addEventListener('abort',()=>{clearTimeout(timer);resolve()},{once:true});
   });
   assert(signal.aborted);throw signal.reason;
 }});
 const miss=await nearDeadline(id,readBoth,true);
 assert(miss.incomplete&&miss.books.length===0);
 console.log('PASS slower exact scholarly result and unchanged global lookup deadline');
})().catch(e=>{console.error(e);process.exitCode=1});
