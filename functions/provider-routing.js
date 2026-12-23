'use strict';
// Private server policy. No caller-supplied endpoints, prices or credentials.
const sources=['isbnio','finna','wikidata','dnb','poland','crossref','datacite'];
const limits={isbnio:5000,wikidata:5000,finna:5000,dnb:5000,poland:5000,crossref:5000,datacite:5000};
// A nonzero cost must be supported by a separately reviewed billing integration.
// Today's services have no paid request path, even with a nonzero ceiling.
// Build 116 owner-approved deferral: DataCite's ISBN search repeatedly
// failed the real positive gate. Preserve the schema for older settings,
// but deny use independent of saved flags, quotas or admin inputs.
const deferred=k=>k==='datacite';
const rate=Object.freeze({isbnio:0,finna:0,dnb:0,poland:0,crossref:0,wikidata:0});
function lock(r){
 return {...r,rules:{...r.rules,datacite:{...r.rules.datacite,commercial:false,daily:0}}};
}
function eligible(k,r){
 return !deferred(k)&&r.enabled&&r.rules[k]?.commercial&&r.rules[k].daily>0&&Object.hasOwn(rate,k)&&
  rate[k]===0&&rate[k]<=(r.freeOnly?0:r.budget);
}
const path='appConfig/bookProvidersV1';
const shape=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const initial=()=>lock({order:[...sources],freeOnly:true,budget:0,enabled:true,
 rules:Object.fromEntries(sources.map(k=>[k,{commercial:true,cache:true,retain:false,daily:limits[k]}]))});
function valid(r){
 return !!(shape(r,['order','freeOnly','budget','enabled','rules'])&&Array.isArray(r.order)&&r.order.length===sources.length&&
 sources.every(k=>r.order.includes(k))&&typeof r.enabled==='boolean'&&typeof r.freeOnly==='boolean'&&Number.isSafeInteger(r.budget)&&r.budget>=0&&r.budget<=10000&&
 shape(r.rules,sources)&&sources.every(k=>{
 const v=r.rules[k];return shape(v,['commercial','cache','retain','daily'])&&typeof v.commercial==='boolean'&&typeof v.cache==='boolean'&&typeof v.retain==='boolean'&&Number.isSafeInteger(v.daily)&&v.daily>=0&&v.daily<=limits[k];
 }));
}
function state(raw,time){
 const day=new Date(time).toISOString().slice(0,10),month=day.slice(0,7);
 const s=raw||{day,month,total:0,hits:0,errors:0,today:0,streak:0,until:0,next:0};
 if(!['total','hits','errors','today','streak','until','next'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||s.hits+s.errors>s.total||s.today>s.total||typeof s.day!=='string'||s.day>day||s.month!==s.day.slice(0,7))throw Error('Invalid usage');
 return {...s,day,month,...(s.day!==day?{today:0}:{}),...(s.month!==month?{total:0,hits:0,errors:0}:{})};
}
const meter=(db,k)=>db.doc(path+'/usage/'+k);
async function report(db){
 const time=Date.now(),rows=await db.getAll(...sources.map(k=>meter(db,k)));
 return Object.fromEntries(rows.map((row,i)=>[sources[i],state(row.data(),time)]));
}
// A single bounded document per service. A failed or interrupted call still consumes quota.
function accounting(db,now){
 return {
  async reserve(k,revision,cap){
   if(deferred(k))return false;
   const ref=meter(db,k);
   return db.runTransaction(async tx=>{
    const [policy,row]=await tx.getAll(db.doc(path),ref);
    if((policy.exists?policy.data().revision:0)!==revision)return false;
    const time=now(),s=state(row.data(),time);
    if(s.today>=cap||s.until>time||s.next>time)return false;
    s.cap=cap;s.next=time+(k==='isbnio'?1000:3100);s.today++;s.total++;
    tx.set(ref,s);return s.month;
   });
  },
  async finish(k,month,result,delay=0){
   const ref=meter(db,k);
   await db.runTransaction(async tx=>{
    const row=await tx.get(ref),time=now(),s=state(row.data(),time);
    if(s.month===month){
     if(result==='hit')s.hits++;
     if(result==='error')s.errors++;
    }
    if(result!=='cancelled')s.streak=result==='error'?s.streak+1:0;
    if(delay||s.streak>=3)s.until=Math.max(s.until,time+Math.max(delay,s.streak>=3?900000:0));
    tx.set(ref,s);
   });
  }
 };
}
module.exports={eligible,initial,valid,report,accounting,sources,state,lock,deferred};
