'use strict';
// Server-only fixed destinations. Only the validated ISBN leaves TTC.
// No raw responses, covers, descriptions, private library fields or identity tokens.
const sax=require('sax');
const sources=['finna','wikidata','dnb','poland'];
function text(value){
 if(typeof value!=='string'||value.length>400||/[<>\x00-\x1f]|https?:|www\.|@|data:/i.test(value))return '';
 return value.trim().replace(/\s+/g,' ').replace(/\s+[:/]$/,'');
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
function create({normalize,fetcher=fetch,now=Date.now}){
 const recent=new Map(),running=new Map(),next=new Map();
 async function one(source,id,ms){
  const key=source+id,hit=recent.get(key);
  if(hit&&hit.until>now())return hit.book;
  if(running.has(key))return running.get(key);
  if(next.get(source)>now())throw Error('Cooling down');
  next.set(source,now()+3100);
  const task=(async()=>{
   const response=await fetcher(endpoint(source,id),{signal:AbortSignal.timeout(ms),redirect:'error',credentials:'omit',
    headers:{'User-Agent':'TheThousandthChapter/1.0 (+https://thethousandthchapter.com/contact)',Accept:source==='wikidata'?'application/sparql-results+json':source==='finna'?'application/json':'application/xml, text/xml'}});
   if(!response.ok){
    const delay=response.headers.get('retry-after');
    const wait=delay&&/^\d+$/.test(delay)?Number(delay)*1000:Date.parse(delay)-now();
    next.set(source,now()+Math.max(60000,wait||0));await response.body?.cancel();throw Error('Unavailable');
   }
   const book=parse(source,await smallBody(response),id,normalize);
   if(recent.size>=512)recent.delete(recent.keys().next().value);
   recent.set(key,{until:now()+(book?3600000:300000),book});
   return book;
  })().catch(e=>{next.set(source,Math.max(next.get(source),now()+15000));throw e}).finally(()=>running.delete(key));
  running.set(key,task);return task;
 }
 return async function lookup(id,read){
  if(!/^97[89]\d{10}$/.test(id)||normalize(id)!==id)throw Error('Invalid ISBN');
  const start=now(),first=await read();
  const preferred=id.startsWith('97883')?'poland':id.startsWith('9783')?'dnb':'finna';
  let incomplete=false;
  for(const source of [preferred,...sources.filter(s=>s!==preferred)]){
   const state=await read();
   if(state.revision!==first.revision)return {books:[],incomplete:true};
   if(!state.flags[source])continue;
   const left=5500-(now()-start);
   if(left<300){incomplete=true;break}
   try{
    const book=await one(source,id,Math.min(left,1800));
    if(book){
     const latest=await read();
     if(latest.revision!==first.revision||!latest.flags[source])return {books:[],incomplete:true};
     return {books:[book]};
    }
   }catch{incomplete=true}
  }
  return {books:[],incomplete};
 };
}
module.exports={create,parse};
