'use strict';
// Identical in both deployable packages. No account or book data in projections.
const routing=require('./provider-routing');
const keys=['finna','poland','dnb','wikidata','catalog','external','covers','google','googleArt','open','openArt','otherArt','publisherArt','crossref','enrich','imports'];
const path='appConfig/bookProvidersV1';
// New dedicated display capability; old flags and the stored legacy schema stay unchanged.
const displayKey="openLibraryCoverDisplay";
const hold={google:false,googleArt:false,open:false,openArt:false,publisherArt:false};
const defaults={...Object.fromEntries(keys.map(k=>[k,true])),...hold};
function valid(flags){
 return !!flags&&typeof flags==='object'&&!Array.isArray(flags)&&Object.keys(flags).length===keys.length&&keys.every(k=>Object.hasOwn(flags,k)&&typeof flags[k]==='boolean');
}
function decode(snapshot){
 if(!snapshot.exists)return {revision:0,flags:{...defaults},routing:routing.initial(),[displayKey]:false};
 const data=snapshot.data();
 if(!valid(data?.flags)||!Number.isSafeInteger(data.revision)||data.revision<1||
    (Object.hasOwn(data,displayKey)&&typeof data[displayKey]!=='boolean'))throw Error('Invalid provider configuration');
 const route=data.routing===undefined?routing.initial():data.routing;
 if(!routing.valid(route))throw Error('Invalid routing');
 return {routing:routing.lock(route),revision:data.revision,flags:data.reviewVersion===1?data.flags:{...data.flags,...hold},
  [displayKey]:data.reviewVersion===1&&data[displayKey]===true};
}
function effective({flags:f,revision,routing:r=routing.initial(),[displayKey]:display=false}){
 const result={catalog:f.catalog,enrich:f.external&&f.enrich,[displayKey]:!!(f.external&&f.covers&&display===true)};
 for(const k of ['google','open','crossref','finna','poland','dnb','wikidata'])result[k]=f.external&&f.imports&&f[k];
 for(const k of ['googleArt','openArt','otherArt','publisherArt'])result[k]=f.external&&f.covers&&f[k];
 for(const k of routing.sources)result[k]=!!(f.external&&f.imports&&f[k]!==false&&routing.eligible(k,r));
 const view=Object.defineProperty({revision,flags:result},'routing',{value:r});
 return Object.defineProperty(view,'canFallback',{value:!!(f.external&&f.imports&&f.catalog)});
}
function reader(db,clock=Date.now){
 let until=0,pending,value;
 async function read(tx,force=false){
  const ref=db.doc(path);
  if(tx)return effective(decode(await tx.get(ref)));
  const start=clock();
  if(!force&&value&&start<until&&start>=until-10000)return value;
  if(!pending)pending=ref.get().then(s=>{
   value=effective(decode(s));until=start+10000;return value;
  }).finally(()=>{pending=null});
  return pending;
 }
 // Exact live recheck before returning a modern lookup hit, including a cached hit.
 read.fresh=()=>read(undefined,true);
 return read;
}
module.exports={path,displayKey,valid,decode,effective,reader};
