'use strict';
const project='thousandth-chapter-dev';
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(t);
const enabled=()=>process.env.TTC_BOOKS_AUTHORIZED==='true'&&!!process.env.TTC_QUOTA_BUCKET;
async function status(now){
 if(!enabled())return {state:'Disabled',remaining:null};
 try{
  const file=require('firebase-admin/storage').getStorage().bucket(process.env.TTC_QUOTA_BUCKET).file('private/books-quota/'+day(now)+'.json');
  const [bytes]=await file.download();
  const {used,stop}=JSON.parse(bytes.toString());
  if(!Number.isInteger(used)||!Number.isFinite(stop))throw Error();
  return {state:stop>now||used>=900?'Paused':'Available',remaining:stop>now?0:Math.max(0,900-used)};
 }catch(e){return e.code===404?{state:'Available',remaining:900}:{state:'Unknown',remaining:null}}
}
async function report(now=Date.now(),read=fetch){
 const out={searches:0,exact:0,fallback:0,sources:{},google:await status(now)};
 try{
  const signal=AbortSignal.timeout(7500);
  const token=await read('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'},signal,redirect:'error'});
  const {access_token}=await token.json();
  if(!access_token)throw Error();
  const since=new Date(now-86400000).toISOString();
  let pageToken;
  for(let i=0;i<12;i++){
   const r=await read('https://logging.googleapis.com/v2/entries:list',{method:'POST',signal,redirect:'error',headers:{Authorization:'Bearer '+access_token,'Content-Type':'application/json'},
    body:JSON.stringify({resourceNames:['projects/'+project],filter:'resource.type="cloud_run_revision" AND resource.labels.service_name="ttccataloglookup" AND jsonPayload.ttcProviderV1=true AND timestamp>="'+since+'"',orderBy:'timestamp desc',pageSize:1000,pageToken})});
   if(!r.ok)throw Error();
   const data=await r.json();
   for(const {jsonPayload:v} of data.entries||[]){
    for(const key of ['searches','exact','fallback'])out[key]+=Number(v[key])||0;
    for(const [k,a] of Object.entries(v.sources||{})){
     if(!/^[a-zA-Z]{2,24}$/.test(k)||k in Object.prototype||!Array.isArray(a))continue;
     const sum=out.sources[k]??=[0,0,0,0];
     for(let n=0;n<4;n++)sum[n]+=Number(a[n])||0;
    }
   }
   pageToken=data.nextPageToken;
   if(!pageToken)return out;
  }
  out.partial=true;
 }catch{out.unavailable=true}
 return out;
}
module.exports={report,enabled};