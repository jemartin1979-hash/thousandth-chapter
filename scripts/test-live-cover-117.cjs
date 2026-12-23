"use strict";
// One finite, deliberately varied public ISBN sample, not a catalog crawler.
// Never use a private library, save pixels, retry a declined request, or call a paid API.
const assert=require("node:assert/strict");
const samples=[
 ["9780385533225","provider example"],["9780385472579","provider example"],
 ["9780439023481","YA fiction"],["9780061120084","literary fiction"],
 ["9780306406157","scholarly"],["9780141439518","classic"],
 ["9780590353427","children's fiction"],["9780062316110","nonfiction"],
 ["9780143127741","health nonfiction"],["9780765326355","fantasy"]
];
const normalize=v=>{
 const s=String(v??"").replace(/[- ]/g,"").toUpperCase();
 if(/^\d{9}[\dX]$/.test(s)){
  if([...s].reduce((a,c,i)=>a+(c==="X"?10:Number(c))*(10-i),0)%11!==0)return "";
  return "978"+s.slice(0,9)+(10-[..."978"+s.slice(0,9)].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10;
 }
 return /^97[89]\d{10}$/.test(s)&&[...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0?s:"";
};
function dimensions(buf){
 if(buf.length>=24&&buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return [buf.readUInt32BE(16),buf.readUInt32BE(20)];
 if(buf.length<4||buf[0]!==255||buf[1]!==216)return [];
 let i=2;
 while(i+4<buf.length){
  if(buf[i++]!==255)return [];
  while(i<buf.length&&buf[i]===255)i++;
  const mark=buf[i++];
  if(mark===0xd9||mark===0xda||i+2>buf.length)return [];
  const size=buf.readUInt16BE(i);
  if(size<2||i+size>buf.length)return [];
  if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(mark)&&size>=7)return [buf.readUInt16BE(i+5),buf.readUInt16BE(i+3)];
  i+=size;
 }
 return [];
}
const good=([w,h])=>Number.isInteger(w)&&Number.isInteger(h)&&Math.min(w,h)>=240&&Math.max(w,h)>=400&&w*h<=48_000_000;
let last=0,requests=0;
async function get(url,cap){
 await new Promise(r=>setTimeout(r,Math.max(0,1100-(Date.now()-last))));
 last=Date.now();requests++;
 const started=last,ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),5000);
 try{
  const response=await fetch(url,{signal:ctl.signal,credentials:"omit",headers:{"User-Agent":"TheThousandthChapter release QA (billing@saltforkdigital.com)"}});
  if([403,429].includes(response.status)){await response.body?.cancel();throw Object.assign(Error("Provider rate limited; stop without retry"),{limited:true,status:response.status});}
  if(!response.ok){await response.body?.cancel();return {status:response.status,ms:Date.now()-started};}
  const dest=new URL(response.url||url);
  if(dest.protocol!=="https:"||!/(?:^|\.)(?:openlibrary\.org|archive\.org)$/.test(dest.hostname)){await response.body?.cancel();throw Error("Unexpected response host");}
  const chunks=[];let length=0;
  for await(const chunk of response.body){length+=chunk.length;if(length>cap){ctl.abort();throw Error("Oversized response");}chunks.push(chunk);}
  return {status:response.status,bytes:Buffer.concat(chunks),ms:Date.now()-started};
 }catch(error){if(error.limited)throw error;return {status:0,ms:Date.now()-started};}
 finally{clearTimeout(timer);}
}
(async()=>{
 assert(samples.every(([isbn])=>normalize(isbn)===isbn),"Only fixed valid ISBN fixtures");
 const rows=[];
 for(const [isbn,category] of samples){
  const r=await get("https://covers.openlibrary.org/b/isbn/"+isbn+"-L.jpg?default=false",8*1024*1024);
  const size=r.bytes?dimensions(r.bytes):[],usable=good(size);
  rows.push({isbn,category,status:r.status,width:size[0]||0,height:size[1]||0,ms:r.ms,usable});
  console.log("COVER SAMPLE",JSON.stringify(rows.at(-1)));
 }
 const hits=rows.filter(x=>x.usable),latency=rows.map(x=>x.ms).sort((a,b)=>a-b),pct=p=>latency[Math.ceil(latency.length*p)-1];
 console.log("COVER SAMPLE SUMMARY",JSON.stringify({usable:hits.length,total:rows.length,missing:rows.filter(x=>x.status===404).length,unusable:rows.filter(x=>x.status===200&&!x.usable).length,unavailable:rows.filter(x=>x.status!==200&&x.status!==404).length,p50ms:pct(.5),p90ms:pct(.9)}));
 assert(rows.slice(0,2).some(x=>x.usable),"At least one official API example must deliver usable large artwork");
 let exact=null;
 // One or two official ISBN edition lookups only, then at most two of their
 // verified positive cover IDs. Never scrape work-level image guesses.
 for(const [isbn] of samples.slice(0,2)){
  const r=await get("https://openlibrary.org/isbn/"+isbn+".json",250000);
  if(!r.bytes)continue;
  const rec=JSON.parse(r.bytes.toString("utf8"));
  if(!/^\/books\/OL\d+M$/.test(rec?.key||""))continue;
  if(![...(rec.isbn_13||[]),...(rec.isbn_10||[])].some(s=>normalize(s)===isbn))continue;
  const ids=[...new Set((rec.covers||[]).filter(v=>Number.isSafeInteger(v)&&v>0))].slice(0,2);
  if(ids.length){exact={isbn,ids};break;}
 }
 assert(exact,"Expected exact edition positive cover-ID record from an official sample");
 let usableIDs=0;
 for(const id of exact.ids){
  const r=await get("https://covers.openlibrary.org/b/id/"+id+"-L.jpg?default=false",8*1024*1024);
  const size=r.bytes?dimensions(r.bytes):[];if(good(size))usableIDs++;
  console.log("COVER EDITION SAMPLE",JSON.stringify({isbn:exact.isbn,id,status:r.status,width:size[0]||0,height:size[1]||0,ms:r.ms,usable:good(size)}));
 }
 assert(usableIDs>0,"Verified exact-edition cover ID must return a usable large image");
 assert(requests<=14);
 console.log("PASS finite public direct large cover and exact edition positive smoke; no pixel retention, no private data, requests="+requests);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
