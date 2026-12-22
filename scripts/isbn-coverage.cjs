const {isbn13}=require('../functions/community-catalog');
const crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update('TTC-2026-12-22-'+s).digest('hex');
const ua={'User-Agent':'TheThousandthChapter/1.0 (https://thethousandthchapter.com/contact; billing@saltforkdigital.com)'};
async function get(url,t=35000){
 const r=await fetch(url,{headers:ua,signal:AbortSignal.timeout(t),redirect:'error'});
 if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,100));return r.json()
}
(async()=>{
 const ids=['9780439023481','9781619634442','9780593355275','9781501110368','9780061120084'];
 const tasks={
 seed:async()=>{const r=await get("https://data.seattle.gov/resource/tmmm-ytt6.json?checkoutyear=2026&checkoutmonth=4&materialtype=BOOK&usageclass=Physical&$limit=12000&$select=title,creator,isbn,publicationyear,publisher,checkouts");return [r.length,r.filter(x=>x.isbn).length]},
 ol:async()=>Object.values(await get('https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys='+ids.map(x=>'ISBN:'+x).join(','))).map(b=>[b.title,b.identifiers.isbn_13,b.cover?.medium]),
 po:async()=>{const r=await fetch('https://data.bn.org.pl/api/institutions/bibs.marcxml?boolean=true&limit=10&isbnIssn='+encodeURIComponent('9788365646156 | '+ids[0]),{headers:ua});let s=await r.text();return [r.status,s.slice(0,230),s.includes('9788365646156')]},
 de:async()=>{let r=await fetch('https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml&maximumRecords=10&query='+encodeURIComponent('isbn=9783551551672 or isbn='+ids[0]),{headers:ua});let s=await r.text();return [r.status,s.length,s.slice(0,400),s.includes('9783551551672')]},
 cross:async()=>{let r=await get('https://api.crossref.org/works?filter='+ids.map(id=>'isbn:'+id).join(',')+'&rows=5&select=title,author,ISBN,type');return [r.message['total-results']]}}
 await Promise.all(Object.entries(tasks).map(async([k,fn])=>{try{console.log('TTCDATA',k,JSON.stringify(await fn()))}catch(e){console.log('TTCDATA',k,e.message)}}))
})()