const {isbn13}=require('../functions/community-catalog');
const crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update('TTC-2026-12-22-'+s).digest('hex');
const ua={'User-Agent':'TheThousandthChapter/1.0 (https://thethousandthchapter.com/contact; billing@saltforkdigital.com)'};
async function get(url,t=35000){
 const r=await fetch(url,{headers:ua,signal:AbortSignal.timeout(t),redirect:'error'});
 if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,100));return r.json()
}

const {parse}=require('../functions/open-editions');
const assert=require('node:assert/strict');
const data=require('./us-sample.json'),seen=new Set(data.map(b=>b.id));
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
const clean=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/&/g,' and ').replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
async function seed(){
 const params=new URLSearchParams({checkoutyear:2026,checkoutmonth:4,materialtype:'BOOK',usageclass:'Physical',$limit:12000,$select:'title,creator,isbn,publicationyear,publisher,checkouts'});
 const list=await get('https://data.seattle.gov/resource/tmmm-ytt6.json?'+params);
 const books=[];
 for(let b of list){
  let codes=[...new Set((b.isbn||'').split(',').map(x=>isbn13(x.trim())).filter(Boolean))];
  if(codes.length!==1||!/^97(8[01]|98)/.test(codes[0])||!b.creator||!b.title)continue;
  let id=codes[0],y=+(b.publicationyear?.match(/(?:19|20)\d\d/)?.[0]||0);
  if(y<1980||y>2024||seen.has(id))continue;
  const title=b.title.split(' / ')[0].trim();
  if(!/[A-Za-z]/.test(title)||title.length>160||/deluxe edition|special edition|anniversary edition|audiobook/i.test(title))continue;
  if(!/\b(random house|penguin|viking|knopf|little, brown|simon & schuster|harper|harpercollins|scholastic|doubleday|simon and schuster|ballantine|st\.? martin|macmillan|bantam|putnam|vintage|scribner|norton|hachette|abrams|hyperion|tor books|william morrow|harcourt|mifflin|candlewick|farrar|little brown|simon pulse|marvel|dc comics|harperteen|henry holt|s&s|chronicle books|knopf|sourcebooks|dutton|harperone|disney|wiley|berkley|harpercollins|simon spotlight|ten speed press|national geographic|crown|del rey|harper childrens|grand central|schuster|viz media|ecco|algonquin|bloomsbury usa|amazing books|a[a.]a[a.] knopf)\b/i.test(b.publisher||''))continue;
  seen.add(id);books.push({id,title,y,a:b.creator.split(' / ')[0].slice(0,65),p:b.publisher.slice(0,70),group:'backlist'})
 }
 console.log('TTCDATA Eligible',books.length);
 data.push(...books.sort((a,b)=>hash(a.id).localeCompare(hash(b.id))).slice(0,500));
 assert.equal(data.length,1000);assert.equal(new Set(data.map(b=>b.id)).size,1000);
 for(const b of data){assert.equal(isbn13(b.id),b.id);b.results={};}
 data.sort((a,b)=>hash(a.id).localeCompare(hash(b.id)));
}
function wikidata(ids){
 const values=ids.flatMap(id=>[id,...Array.from({length:7},(_,j)=>[id.slice(0,3),id[3],id.slice(4,5+j),id.slice(5+j,12),id.slice(12)].join('-'))]);
 const q='SELECT ?isbn ?title ?author WHERE { VALUES ?isbn { '+values.map(x=>'"'+x+'"').join(' ')+' } ?item wdt:P212 ?isbn ; wdt:P1476 ?title . OPTIONAL { ?item wdt:P2093 ?author } } LIMIT 150';
 return 'https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(q);
}
function url(source,ids){
 switch(source){
 case 'OL':return 'https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys='+ids.map(id=>'ISBN:'+id).join(',');
 case 'WD':return wikidata(ids);
 case 'PL':return 'https://data.bn.org.pl/api/institutions/bibs.marcxml?boolean=true&limit=100&isbnIssn='+encodeURIComponent(ids.join(' | '));
 case 'DE':return 'https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml&maximumRecords=100&query='+encodeURIComponent(ids.map(id=>'isbn='+id).join(' or '));
 case 'CR':return 'https://api.crossref.org/works?filter='+ids.map(id=>'isbn:'+id).join(',')+',type:book,type:monograph,type:edited-book,type:reference-book&rows=300&select=title,author,ISBN,type'
 }
}
function decode(source,id,raw,json){
 if(source==='OL'){
  const book=json['ISBN:'+id];if(!book)return null;
  const ids=[...new Set([...(book.identifiers?.isbn_13||[]),...(book.identifiers?.isbn_10||[])].map(isbn13).filter(Boolean))];
  if(!ids.includes(id))return {bad:true};
  const cover=Object.values(book.cover||{}).map(x=>x.match(/^https?:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[SML]\.jpg/)?.[1]).find(Boolean);
  return {title:book.title,author:book.authors?.map(x=>x.name).join(';'),cover,multi:ids.length>1};
 }
 if(source==='CR'){
  let b=json.message.items.find(b=>['book','monograph','edited-book','reference-book'].includes(b.type)&&b.ISBN?.some(x=>isbn13(x)===id));
  if(!b?.title?.[0]||!b.author?.length)return null;
  return {title:b.title[0],author:b.author.map(v=>v.name||[v.given,v.family].join(' ')).join(';')};
 }
 return parse(source==='WD'?'wikidata':source==='PL'?'poland':'dnb',raw,id,isbn13);
}
async function batch(source,size,delay){
 let errors=0,streak=0;
 for(let i=0;i<data.length;i+=size){
  const chunk=data.slice(i,i+size),ids=chunk.map(b=>b.id);
  if(streak>=3){for(const b of chunk)b.results[source]='!';errors+=chunk.length;continue}
  if(i)await sleep(delay);
  try{
   const r=await fetch(url(source,ids),{signal:AbortSignal.timeout(15000),headers:ua,redirect:'error'});
   if(!r.ok){if(r.status===429||r.status===403)streak=3;throw Error('status '+r.status)}
   const raw=await r.text(),json=['OL','WD','CR'].includes(source)?JSON.parse(raw):null;
   if(source==='DE'&&(!raw.includes('numberOfRecords')||raw.includes('diagnostics>')))throw Error('SRU response');
   if(source==='PL'&&!raw.includes('collection'))throw Error('MARC response');
   for(let b of chunk)b.results[source]=decode(source,b.id,raw,json);
   streak=0;
  }catch(e){console.log('TTCDATA failed',source,i,e.message.slice(0,80));for(let b of chunk)b.results[source]='!';errors+=chunk.length;streak++}
 }
 console.log('TTCSUM',source,errors,data.filter(b=>b.results[source]?.title).length);
}
(async()=>{
 await seed();
 await Promise.all([batch('OL',20,1150),batch('WD',18,1300),batch('DE',25,1100),batch('PL',25,1200),batch('CR',20,1200)]);
 for(const b of data){
  const row=[b.id,b.group,b.y,b.title,b.a,b.p||'',Object.fromEntries(Object.entries(b.results).filter(([,v])=>v).map(([k,v])=>[k,v==='!'?'!':v.bad?'?':[v.title?.slice(0,190),v.author?.slice(0,140)||'',v.cover||'',v.multi?1:0]]))];
  console.log('TTCROW '+JSON.stringify(row));
 }
})().catch(e=>{console.error('TTCDATA error',e);process.exitCode=1})
