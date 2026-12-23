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
 const read=async()=>({flags:{isbnio:true,crossref:true},routing:r,revision:0});
 const query=create({normalize:isbn13,db,now:()=>time,credential:async()=>'test-credential',fetcher:async(url,o)=>{
  calls++;assert.equal(o.redirect,'error');
  if(url.startsWith('https://isbn.io/')){assert(!o.headers.Authorization);return new Response(JSON.stringify({...record,claims:[{...claim,source:'openlibrary'}]}))}
  assert(!o.headers.Authorization);
  const u=new URL(url);
  assert.equal(u.hostname,'api.crossref.org');
  assert.equal(u.searchParams.get('filter'),'isbn:'+id);
  assert.equal(u.searchParams.get('select'),'title,author,ISBN,type');
  return new Response(cross);
 }});
 assert.equal((await query(id,read)).books.length,0);
 assert.equal((await query(id,read,true)).books[0].source,'crossref');
 assert.equal((await query(id,read,true)).books[0].source,'crossref');assert.equal(calls,2);
 assert(!JSON.stringify([...mem]).includes(id));
 assert.equal(mem.get('appConfig/bookProvidersV1/usage/isbnio').cap,100);
 console.log('PASS claims, rights, malformed inputs, anonymous free-only access, quotas, fallback, cache, legacy support');
})().catch(e=>{console.error(e);process.exitCode=1});

// Regression: an exact scholarly result arriving after the old 2.8s cap
// but before the new modern lookup budget is accepted. The total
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
    time+=7700;return new Response(JSON.stringify({isbn13:id,valid:true,assigned:false}));
   }
   // Only 300ms remains, even though the provider-specific cap is 5000.
   // Keep the short test timer referenced, because AbortSignal.timeout is unref'd.
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Global deadline not enforced')),900);
    signal.addEventListener('abort',()=>{clearTimeout(timer);resolve()},{once:true});
   });
   assert(signal.aborted);throw signal.reason;
 }});
 const miss=await nearDeadline(id,readBoth,true);
 assert(miss.incomplete&&miss.books.length===0);
 console.log('PASS slower exact scholarly result and bounded remaining global lookup deadline');
})().catch(e=>{console.error(e);process.exitCode=1});

// The modern router hedges only when the primary stalls, with a hard wall
// clock deadline and at most 3 live providers. Earlier clients remain serial.
;(async()=>{
 const routing=require('./provider-routing'),route=routing.initial();
 const cross=JSON.stringify({message:{items:[{type:'book',ISBN:[id],title:['Sample'],author:[{family:'Name'}]}]}});
 const claim={excluded:false,reason:null,record:'abc',source:'loc',outliers:[],title:'Safe',contributors:[{name:'Author',role:'A01'}]};
 const isbnio=JSON.stringify({isbn13:id,valid:true,assigned:true,edition:{sources:[{id:'loc',record:'abc',license:'public domain'}]},claims:[claim]});
 const wait=(ms,signal)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms);
  function cancel(){clearTimeout(timer);reject(signal.reason)}
  if(signal.aborted)cancel();else signal.addEventListener('abort',cancel,{once:true});
 });
 const policy=flags=>async()=>({flags,routing:route,revision:0});
 const all=Object.fromEntries(route.order.map(k=>[k,true]));
 let calls=0;
 const fast=create({normalize:isbn13,fetcher:async(url,{headers})=>{
  assert.equal(new URL(url).hostname,'isbn.io');
  assert(!headers.Authorization);
  calls++;return new Response(isbnio);
 }});
 assert.equal((await fast(id,policy(all),true)).books[0].source,'isbnio');
 assert.equal(calls,1);
 assert.equal((await fast(id,policy(all),true)).books[0].source,'isbnio');
 assert.equal(calls,1);

 // The later source's verified cached hit must win before any new network call.
 const hosts=[];
 const cache=create({normalize:isbn13,fetcher:async url=>{
  hosts.push(new URL(url).hostname);return new Response(cross);
 }});
 assert.equal((await cache(id,policy({crossref:true}),true)).books[0].source,'crossref');
 assert.equal((await cache(id,policy(all),true)).books[0].source,'crossref');
 assert.deepEqual(hosts,['api.crossref.org']);

 // A revoked result may not escape from an in-flight or cached hit.
 const revoked=policy({isbnio:true});
 revoked.fresh=async()=>({flags:{},routing:route,revision:1});
 assert.deepEqual(await fast(id,revoked,true),{books:[],incomplete:true});
 assert.equal(calls,1);

 // One slow primary with two hedged providers; the winner cancels losers.
 const start=Date.now(),launched=[],aborted=[];let active=0,peak=0;
 const mem=new Map(),db={doc:k=>k,runTransaction:f=>f({getAll:async(...keys)=>keys.map(k=>({exists:mem.has(k),data:()=>mem.get(k)})),get:async k=>({data:()=>mem.get(k)}),set:(k,v)=>mem.set(k,v)})};
 const hedged=create({normalize:isbn13,db,fetcher:async(url,{signal,headers})=>{
  assert(!headers.Authorization);
  const host=new URL(url).hostname;
  launched.push([host,Date.now()-start]);peak=Math.max(peak,++active);
  try{
   if(host==='api.finna.fi'){await wait(150,signal);return new Response(fin);}
   await wait(4999,signal);throw Error('Unexpected completion');
  }catch(e){if(signal.aborted)aborted.push(host);throw e;}
  finally{active--;}
 }});
 const winner=await hedged(id,policy(all),true);
 assert.equal(winner.books[0].source,'finna');
 assert.equal(peak,3);
 assert.equal(launched.length,3);
 assert(launched[0][1]<600&&launched.slice(1).every(x=>x[1]>=2400));
 await new Promise(r=>setTimeout(r,30));
 assert(aborted.includes('isbn.io')&&aborted.includes('query.wikidata.org'));
 for(const source of ['isbnio','wikidata']){
  const row=mem.get('appConfig/bookProvidersV1/usage/'+source);
  assert.equal(row.total,1);assert.equal(row.errors,0);assert.equal(row.streak,0);
 }

 // Separate subscribers can finish at different times. Cancelling one does
 // not abort an already shared fetch while another lookup still needs it.
 let primaryCount=0,primaryAborted=false;
 const shared=create({normalize:isbn13,fetcher:async(url,{signal})=>{
  if(new URL(url).hostname==='isbn.io'){
   primaryCount++;signal.addEventListener('abort',()=>{primaryAborted=true},{once:true});
   await wait(3400,signal);return new Response(isbnio);
  }
  return new Response(fin);
 }});
 const a=shared(id,policy({isbnio:true,finna:true}),true);
 await new Promise(r=>setTimeout(r,100));
 const b=shared(id,policy({isbnio:true}),true);
 assert.equal((await a).books[0].source,'finna');
 assert.equal((await b).books[0].source,'isbnio');
 assert.equal(primaryCount,1);assert(!primaryAborted);

 // Previous clients have no access to new sources and never hedge.
 const legacyCalls=[];
 const legacy=create({normalize:isbn13,fetcher:async(url,{signal})=>{
  legacyCalls.push(new URL(url).hostname);
  if(url.includes('finna')){await wait(2300,signal);throw Error('Legacy timer failed');}
  return new Response(wiki);
 }});
 assert.equal((await legacy(id,policy(all))).books[0].source,'wikidata');
 assert.deepEqual(legacyCalls,['api.finna.fi','query.wikidata.org']);
 console.log('PASS modern fast/cache first, delayed fallback, 3-provider cap, cancellation accounting, shared cancellation and policy revocation; legacy serial');
})().catch(e=>{console.error(e);process.exitCode=1});

;(async()=>{
 const stalled=create({normalize:isbn13,fetcher:async()=>{throw Error('Unexpected network')}});
 const before=Date.now();
 assert.deepEqual(await stalled(id,()=>new Promise(()=>{}),true),{books:[],incomplete:true});
 assert(Date.now()-before>=7900&&Date.now()-before<9000);
 console.log('PASS real 8-second wall-clock hard cap including stalled policy read');
})().catch(e=>{console.error(e);process.exitCode=1});

// Deferral is a server release condition, not a UI preference: a stale
// stored rule, forged enabled input, and legacy path cannot call DataCite.
;(async()=>{
 const routing=require('./provider-routing');
 const route=routing.initial();
 assert.equal(route.rules.datacite.commercial,false);
 assert.equal(route.rules.datacite.daily,0);
 const stale=structuredClone(route);stale.rules.datacite.commercial=true;stale.rules.datacite.daily=5000;
 assert(routing.valid(stale));assert(!routing.eligible('datacite',stale));
 let calls=0;
 const lookup=create({normalize:isbn13,fetcher:async()=>{calls++;throw Error('Deferred provider called')}});
 const read=async()=>({flags:{datacite:true},routing:stale,revision:1});
 for(const modern of [true,false])assert.deepEqual(await lookup(id,read,modern),{books:[],incomplete:false});
 assert.equal(calls,0);
 const meter=routing.accounting({doc:()=>{throw Error('Deferred meter should not write')}},Date.now);
 assert.equal(await meter.reserve('datacite',1,5000),false);
 console.log('PASS DataCite release lock denies stale enabled rules, legacy and modern network calls and quota reservation');
})().catch(e=>{console.error(e);process.exitCode=1});
