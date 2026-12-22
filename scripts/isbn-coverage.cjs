const {isbn13}=require('../functions/community-catalog');
const crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update('TTC-2026-12-22-'+s).digest('hex');
const ua={'User-Agent':'TheThousandthChapter/1.0 (https://thethousandthchapter.com/contact; billing@saltforkdigital.com)'};
async function get(url,t=35000){
 const r=await fetch(url,{headers:ua,signal:AbortSignal.timeout(t),redirect:'error'});
 if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,100));return r.json()
}
async function sample(){
const unique=new Map();
for(const month of [4,7,1,9,10,11]){
 try{
 const params=new URLSearchParams({checkoutyear:2026,checkoutmonth:month,materialtype:'BOOK',usageclass:'Physical',$select:'title,creator,isbn,publicationyear,publisher,checkouts',$limit:200000,$where:"isbn is not null and publisher is not null and creator is not null"});
 const list=await get('https://data.seattle.gov/resource/tmmm-ytt6.json?'+params,65000);
 for(let b of list){
 let codes=Array.from(new Set(b.isbn.split(',').map(x=>isbn13(x.trim())).filter(Boolean)));if(codes.length!==1||!/^97(8[01]|98)/.test(codes[0]))continue;
 let id=codes[0],year=+(b.publicationyear?.match(/(?:19|20)\d\d/)?.[0]||0);
 let title=b.title.split(' / ')[0].replace(/\s+$/,'');if(!year||year>2026||!title||!/[A-Za-z]/.test(title)||title.length>190||!b.creator)continue;
 if(unique.has(id))continue;
 const info={id,title,a:b.creator.split(' / ')[0].slice(0,70),y:year,p:b.publisher.slice(0,90),n:+b.checkouts};
 unique.set(id,info)
 }
 let all=[...unique.values()];
 console.log("TTCDATA",month,list.length,all.length,'indie',all.filter(indie).length,'special',all.filter(special).length,'2026',all.filter(b=>b.y===2026).length);
 }catch(e){console.log('TTCDATA',month,e.message)}
}
return [...unique.values()].sort((a,b)=>hash(a.id).localeCompare(hash(b.id)));
}
const indie=b=>/independently published|self[ -]?published|createspace|kindle direct publishing|kdp\b|published by (the )?author/i.test(b.p);
const special=b=>/\b(deluxe|special|collectors?|collector['’]s|limited|anniversary|illustrated|expanded|annotated|gift)\s+(?:\d+\w+\s+)?edition\b/i.test(b.title);

(async()=>{let src=await sample();
for(let f of [indie,special])console.log('TTCDATA',JSON.stringify(src.filter(f).slice(0,6)));
console.log('TTCDATA',JSON.stringify(src.filter(b=>/^9798/.test(b.id)).slice(0,5)));
})();