'use strict';
// Changing this requires review of written permission and a new deployment.
// Never enable the legacy global google or googleArt flags.
const PERMISSION=false;
const cap=900;
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(t);
function reset(t){
 const today=day(t);let lo=Math.floor(t/1000),hi=lo+26*3600;
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(day(mid*1000)===today)lo=mid;else hi=mid}
 return hi*1000;
}
// Generation preconditions serialize reservations across instances. A missing
// configuration or a storage failure MUST NOT fall back to direct access.
function ledger(bucket){
 return async (date,update)=>{
  const file=bucket.file('private/books-quota/'+date+'.json');
  for(let i=0;i<6;i++){
   try{
    let generation=0,current={used:0,recent:[],stop:0};
    try{
     const [meta]=await file.getMetadata();generation=meta.generation;
     const [bytes]=await bucket.file(file.name,{generation}).download();
     current=JSON.parse(bytes.toString());
    }catch(e){if(e.code!==404)throw e;if(generation)continue}
    if(!Number.isInteger(current.used)||current.used<0||!Array.isArray(current.recent)||!Number.isFinite(current.stop))throw Error('Invalid ledger');
    const result=update(current);
    if(!result.write)return result;
    await file.save(JSON.stringify(current),{resumable:false,preconditionOpts:{ifGenerationMatch:generation}});
    return result;
   }catch(e){if(Number(e.code)!==412)throw e}
  }
  throw Error('Busy');
 };
}
function create({change,clock=Date.now,request}){
 let asleep=0;
 return async query=>{
  const t=clock(),date=day(t),until=reset(t);
  if(t<asleep)return {items:[],until:asleep};
  const slot=await change(date,s=>{
   if(s.stop>t||s.used>=cap)return {until:s.used>=cap?until:s.stop};
   s.recent=s.recent.filter(x=>x>t-60000);
   if(s.recent.length>=90)return {until:Math.min(...s.recent)+60000};
   s.used++;s.recent.push(t);return {write:true,used:s.used};
  });
  if(slot.until){asleep=slot.until;return {items:[],until:slot.until}}
  if(day(clock())!==date)return {items:[]};
  if(slot.used>=cap)asleep=until;
  const response=await request(query);
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   const reason=JSON.stringify(data.error||{});
   if([403,429].includes(response.status)||/dailyLimitExceeded|quotaExceeded/i.test(reason)){
    const short=/per minute|userRateLimitExceeded/i.test(reason)&&!/daily|per day/i.test(reason);
    const stop=short?Math.min(until,clock()+65000):until;
    asleep=Math.max(asleep,stop);
    await change(date,s=>{s.stop=Math.max(s.stop,stop);return {write:true}});
    return {items:[],until:asleep};
   }
   throw Error('Unavailable');
  }
  return {items:(data.items||[]).slice(0,40),until:asleep};
 };
}
let run;
async function fallback(d,isbn){
 if(!PERMISSION||process.env.TTC_BOOKS_ENABLED!=='true'||!process.env.TTC_BOOKS_KEY||!process.env.TTC_QUOTA_BUCKET)return {items:[],disabled:true};
 const clean=v=>typeof v==='string'?v.replace(/[^\p{L}\p{N} .'-]/gu,' ').trim().slice(0,150):'';
 const title=clean(d.title),author=clean(d.author);
 const query=isbn?'isbn:'+isbn:[title&&'intitle:"'+title+'"',author&&'inauthor:"'+author+'"'].filter(Boolean).join(' ');
 if(!isbn&&Math.max(title.length,author.length)<3)return {items:[]};
 run??=create({change:ledger(require('firebase-admin/storage').getStorage().bucket(process.env.TTC_QUOTA_BUCKET)),
  request:q=>fetch('https://www.googleapis.com/books/v1/volumes?maxResults=40&langRestrict=en&q='+encodeURIComponent(q),
   {headers:{'X-Goog-Api-Key':process.env.TTC_BOOKS_KEY},signal:AbortSignal.timeout(5800),redirect:'error'})});
 try{return await run(query)}catch{return {items:[],unavailable:true}}
}
module.exports={fallback,create,ledger,day,reset};