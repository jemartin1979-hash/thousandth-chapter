'use strict';
// Server-only fixed destinations. Only the validated ISBN leaves TTC.
// No raw responses, covers, descriptions, private library fields or identity tokens.
const sax=require('sax');
const sources=['finna','wikidata','dnb','poland'];
function text(value){
 if(typeof value!=='string'||value.length>400||/[<>\x00-\x1f]|https?:|www\.|@|data:/i.test(value))return '';
 return value.trim().replace(/\s+/g,' ').replace(/\s+[:/]$/,'');
}
const routing=require('./provider-routing');
// Allow only separately licensed source claims. Never use aggregated fields or art.
const approved={loc:'public domain',bnb:'CC0',harvard:'CC0',columbia:'CC0',princeton:'CC0',cornell:'CC0',k10plus:'CC0',b3kat:'CC0',dnb:'CC0',hathitrust:'CC0',crossref:'CC0',finna:'CC0',poland:'CC0'};
function claims(raw,id){
 const record=JSON.parse(raw);
 if(record.isbn13!==id||record.valid!==true||record.assigned!==true||!record.edition)return null;
 if(!Array.isArray(record.claims)||!Array.isArray(record.edition.sources))throw Error('Missing provenance');
 for(const c of record.claims){
  if(c?.excluded!==false||c.reason!==null||!Array.isArray(c.outliers)||c.outliers.length||
     !Object.hasOwn(approved,c.source)||typeof c.record!=='string'||!c.record||
     !record.edition.sources.some(s=>s.id===c.source&&s.record===c.record&&s.license===approved[c.source]))continue;
  const title=text(c.title),author=text((c.contributors||[]).filter(a=>a.role==='A01').map(a=>text(a.name)).filter(Boolean).join(', '));
  if(title&&author)return {isbn:id,title,author,source:'isbnio',origin:c.source};
 }
 return null;
}
function scholarly(source,raw,id,normalize){
 const data=JSON.parse(raw),cr=source==='crossref';
 for(const x of cr?data.message.items:data.data.map(d=>d.attributes)){
  if(cr?!['book','monograph','edited-book','reference-book'].includes(x.type):x.types?.resourceTypeGeneral!=='Book')continue;
  const codes=cr?x.ISBN:(x.identifiers||[]).filter(a=>/^ISBN(-1[03])?$/i.test(a.identifierType)).map(a=>a.identifier);
  if(!codes?.some(code=>typeof code==='string'&&/^[0-9Xx -]{10,24}$/.test(code)&&normalize(code)===id))continue;
  const title=text(cr?x.title?.[0]:x.titles?.[0]?.title);
  const author=text((cr?x.author||[]:x.creators||[]).map(a=>text(a.name||[a.given,a.family].filter(Boolean).join(' '))).filter(Boolean).join(', '));
  if(title&&author)return {isbn:id,title,author,source};
 }
 return null;
}
function wikiQuery(id){
 // Exact indexed lookups. ISBN-13 values are often stored with hyphens.
 const ids=[id];
 for(let i=4;i<=8;i++){
  for(let j=i+1;j<=11;j++){
   ids.push([id.slice(0,3),id.slice(3,i),id.slice(i,j),id.slice(j,12),id.slice(12)].join('-'));
  }
 }
 const query='SELECT ?isbn ?title ?author WHERE { VALUES ?isbn { '+ids.map(x=>'"'+x+'"').join(' ')+' } ?item wdt:P212 ?isbn ; wdt:P1476 ?title . OPTIONAL { ?item wdt:P2093 ?author } } LIMIT 4';
 return 'https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(query);
}
function endpoint(source,id){
 switch(source){
  case 'isbnio':return 'https://isbn.io/'+id+'.json?claims=1';
  case 'crossref':return 'https://api.crossref.org/works?filter=isbn:'+id+'&rows=4&select=title,author,ISBN,type';
  case 'datacite':return 'https://api.datacite.org/dois?query=identifiers.identifier%3A'+id+'&resource-type-id=book&disable-facets=true&page%5Bsize%5D=4&fields%5Bdois%5D=types,titles,creators,identifiers';
  case 'wikidata':return wikiQuery(id);
  case 'finna':return 'https://api.finna.fi/v1/search?lookfor='+id+'&limit=4&field[]=title&field[]=authors&field[]=cleanIsbn&field[]=isbns';
  case 'poland':return 'https://data.bn.org.pl/api/institutions/bibs.marcxml?limit=4&isbnIssn='+id;
  case 'dnb':return 'https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml&maximumRecords=4&query=isbn%3D'+id;
  default:throw Error('Unknown service');
 }
}
function marc(xml){
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unexpected declaration');
 const parser=sax.parser(true,{strictEntities:true}),rows=[];
 let row,field,key,buffer='',depth=0;
 parser.onopentag=node=>{
  if(++depth>40)throw Error('Unexpected record depth');
  const name=node.name.split(':').pop();
  if(name==='record')row={ids:[]};
  if(name==='datafield')field=node.attributes.tag;
  if(name==='subfield'&&field&&row){
   key=field+node.attributes.code;buffer='';
  }
 };
 parser.ontext=parser.oncdata=s=>{if(key)buffer+=s};
 parser.onclosetag=tag=>{
  depth--;
  const name=tag.split(':').pop();
  if(name==='subfield'&&key&&row){
   if(key==='020a')row.ids.push(buffer.replace(/\s*\(.*$/,''));
   if(key==='245a')row.title=buffer;
   if(key==='100a')row.author=buffer;
   key=null;
  }
  if(name==='datafield')field=null;
  if(name==='record'&&row){if(row.title)rows.push(row);row=null;}
 };
 parser.write(xml).close();
 return rows;
}
function parse(source,raw,id,normalize){
 if(source==='isbnio')return claims(raw,id);
 if(source==='crossref'||source==='datacite')return scholarly(source,raw,id,normalize);
 let rows;
 if(source==='finna'){
  rows=JSON.parse(raw).records.map(v=>({ids:[v.cleanIsbn,...(Array.isArray(v.isbns)?v.isbns:[])].map(s=>typeof s==='string'?s.replace(/\s+[^0-9Xx -].*$/,''):s),title:v.title,author:v.authors?.main}));
 }else if(source==='wikidata'){
  rows=JSON.parse(raw).results.bindings.map(v=>({ids:[v.isbn?.value],title:v.title?.value,author:v.author?.value}));
 }else rows=marc(raw);
 for(const row of rows){
  if(!row.ids.some(v=>typeof v==='string'&&/^[0-9Xx -]{10,24}$/.test(v)&&normalize(v)===id))continue;
  const title=text(row.title),author=text(row.author);
  if(title)return {isbn:id,title,...(author?{author}:{}),source};
 }
 return null;
}
async function smallBody(response){
 const max=256*1024;
 if(Number(response.headers.get('content-length'))>max){await response.body?.cancel();throw Error('Oversize');}
 let n=0;const parts=[];
 for await(const chunk of response.body){
  n+=chunk.length;if(n>max)throw Error('Oversize');parts.push(chunk);
 }
 return Buffer.concat(parts).toString('utf8');
}
// The modern client gets one bounded lookup. Configured order determines
// first chance and fallback launch order; an exact cached or live hit wins.
// One primary initially, then at most three active free providers after 2.5s.
// A cancelled shared subscriber does not cancel another caller's request.
const modernBudget=8000,hedgeDelay=2500,maxConcurrent=3;
// ISBN.io's anonymous single-ISBN endpoint is the reviewed free commercial
// path. A configured key could select a paid or noncommercial plan, so this
// integration deliberately never reads or transmits one.
function create({normalize,fetcher=fetch,now=Date.now,db}){
 const recent=new Map(),running=new Map(),next=new Map();
 const meter=db?routing.accounting(db,now):null;
 const cacheKey=(source,id,policy)=>policy.revision+':'+source+':'+id;
 function subscribe(entry,signal){
  entry.users++;
  return new Promise((resolve,reject)=>{
   let done=false;
   const finish=(fn,value)=>{
    if(done)return;
    done=true;signal?.removeEventListener('abort',cancel);
    if(--entry.users===0&&!entry.settled)entry.controller.abort();
    fn(value);
   };
   const cancel=()=>finish(reject,Error('Lookup cancelled'));
   entry.promise.then(v=>finish(resolve,v),e=>finish(reject,e));
   if(signal?.aborted)cancel();
   else signal?.addEventListener('abort',cancel,{once:true});
  });
 }
 async function one(source,id,deadline,policy,modern=false,signal){
  if(signal?.aborted)throw Error('Lookup cancelled');
  const rule=policy.routing.rules[source],key=cacheKey(source,id,policy),hit=recent.get(key);
  if(rule.cache&&hit&&hit.until>now())return hit.book;
  if(running.has(key)&&!running.get(key).controller.signal.aborted)return subscribe(running.get(key),signal);
  if(next.get(source)>now())throw Error('Cooling down');
  next.set(source,now()+(source==='isbnio'?1000:3100));
  const entry={controller:new AbortController(),users:0,settled:false,promise:null};
  const stop=entry.controller.signal;
  const task=(async()=>{
   // Optional shared metadata is kept separate from reader books and verified editions.
   const ref=db&&rule.retain?db.doc('ttcLookupFactsV1/'+source+'-'+id):null;
   if(ref){
    const saved=(await ref.get()).data();
    if(saved?.version===1&&saved.isbn===id&&saved.source===source&&text(saved.title)&&
     (source!=='isbnio'||Object.hasOwn(approved,saved.origin)))return {
      isbn:id,source,title:text(saved.title),...(text(saved.author)?{author:text(saved.author)}:{}),
      ...(source==='isbnio'?{origin:saved.origin}:{})};
   }
   const cap=source==='isbnio'?Math.min(rule.daily,100):rule.daily;
   if(stop.aborted||now()>=deadline)throw Error('Deadline');
   const month=meter?await meter.reserve(source,policy.revision,cap):true;
   if(!month)throw Error('Limit reached');
   let result='error',delay=0;
   try{
    const headers={'User-Agent':'TheThousandthChapter/1.0 (+https://thethousandthchapter.com/contact)',Accept:source==='wikidata'?'application/sparql-results+json':['finna','isbnio','datacite','crossref'].includes(source)?'application/json':'application/xml, text/xml'};
    const left=deadline-now();
    if(stop.aborted||left<=0)throw Error('Deadline');
    const sourceTimeout=modern?5000:1800;
    const response=await fetcher(endpoint(source,id),{signal:AbortSignal.any([stop,AbortSignal.timeout(Math.min(left,sourceTimeout))]),redirect:'error',credentials:'omit',headers});
    if(!response.ok){
     const retry=response.headers.get('retry-after');
     const wait=retry&&/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-now();
     delay=Math.max(response.status===429?60000:15000,Number.isSafeInteger(wait)?wait:0);
     await response.body?.cancel();throw Error('Unavailable');
    }
    const book=parse(source,await smallBody(response),id,normalize);
    if(stop.aborted)throw Error('Lookup cancelled');
    if(ref&&book&&book.author)await db.runTransaction(async tx=>{
     const current=await tx.get(db.doc('appConfig/bookProvidersV1'));
     if(stop.aborted||current.data()?.revision!==policy.revision)throw Error('Policy changed or cancelled');
     tx.set(ref,{...book,version:1,savedAt:now()});
    });
    if(stop.aborted)throw Error('Lookup cancelled');
    result=book?'hit':'miss';
    if(rule.cache){
     if(recent.size>=512)recent.delete(recent.keys().next().value);
     recent.set(key,{until:now()+(book?3600000:300000),book});
    }
    return book;
   }catch(error){
    // A deliberately cancelled loser still consumes the reserved quota, but
    // is not a provider error. An actual HTTP/rate-limit error still counts.
    if(stop.aborted&&result==='error'&&!delay)result='cancelled';
    throw error;
   }finally{
    if(result==='error')next.set(source,now()+Math.max(delay,15000));
    if(meter)await meter.finish(source,month,result,delay);
   }
  })().finally(()=>{entry.settled=true;if(running.get(key)===entry)running.delete(key);});
  entry.promise=task;running.set(key,entry);return subscribe(entry,signal);
 }
 // Modern lookup has a real wall-clock timer covering policy reads, queues and
 // searches; abort only this lookup's subscriptions at the end.
 function concurrent(id,read){
  const start=now(),deadline=start+modernBudget;
  const controller=new AbortController();
  return new Promise(resolve=>{
   let finished=false,checking=false,hedged=false,incomplete=false,active=0,index=0;
   let route,first,pending=[];
   const end=(books=[],partial=false)=>{
    if(finished)return;
    finished=true;clearTimeout(hard);clearTimeout(hedge);controller.abort();
    resolve(books.length?{books}:{books,incomplete:partial});
   };
   const hard=setTimeout(()=>end([],true),modernBudget);
   const hedge=setTimeout(()=>{hedged=true;pump();},hedgeDelay);
   const valid=(state,source)=>state.revision===first.revision&&state.flags[source]&&routing.eligible(source,state.routing||route);
   async function accept(book,source){
    if(finished||checking)return;
    checking=true;
    try{
     const latest=await (read.fresh?read.fresh():read());
     if(!valid(latest,source)||now()>=deadline)end([],true);
     else end([book]);
    }catch{end([],true);}
   }
   function pump(){
    if(finished||checking||!first)return;
    if(now()>=deadline){end([],true);return;}
    const cap=hedged?maxConcurrent:1;
    while(active<cap&&index<pending.length){
     // Avoid reserving another request with effectively no time remaining.
     if(deadline-now()<250){incomplete=true;index=pending.length;break;}
     const source=pending[index++];active++;
     (async()=>{
      try{
       const state=await read();
       if(finished||checking)return;
       if(state.revision!==first.revision){end([],true);return;}
       if(!valid(state,source))return;
       const book=await one(source,id,deadline,{revision:first.revision,routing:route},true,controller.signal);
       if(book)await accept(book,source);
      }catch{if(!finished)incomplete=true;}
      finally{active--;pump();}
     })();
    }
    if(!checking&&active===0&&index===pending.length)end([],incomplete);
   }
   (async()=>{
    try{
     first=await read();if(finished)return;
     route=first.routing||routing.initial();
     for(const source of route.order){
      if(!valid(first,source))continue;
      const hit=recent.get(cacheKey(source,id,first));
      if(route.rules[source].cache&&hit&&hit.until>now()){
       if(hit.book){await accept(hit.book,source);return;}
       continue; // Cached, definitive miss (no extra outbound request).
      }
      pending.push(source);
     }
     pump();
    }catch{end([],true);}
   })();
  });
 }
 return async function lookup(id,read,modern=false){
  if(!/^97[89]\d{10}$/.test(id)||normalize(id)!==id)throw Error('Invalid ISBN');
  if(modern)return concurrent(id,read);
  // Previous installed beta clients retain their original sequential path.
  const start=now(),first=await read(),route=first.routing||routing.initial();
  let incomplete=false;
  for(const source of route.order){
   if(!sources.includes(source))continue;
   const state=await read();
   if(state.revision!==first.revision)return {books:[],incomplete:true};
   if(!state.flags[source]||!routing.eligible(source,route))continue;
   if(now()-start>5200){incomplete=true;break}
   const deadline=start+5500,controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),Math.max(0,deadline-now()));
   try{
    const book=await one(source,id,deadline,{revision:first.revision,routing:route},false,controller.signal);
    if(book){
     const latest=await read();
     if(latest.revision!==first.revision||!latest.flags[source])return {books:[],incomplete:true};
     return {books:[book]};
    }
   }catch{incomplete=true}
   finally{clearTimeout(timer);}
  }
  return {books:[],incomplete};
 };
}
module.exports={create,parse};
