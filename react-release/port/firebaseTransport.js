'use strict';
const {count}=require('./usage');
// The raw REST paths are not covered by the JS SDK automatically. This
// monitor-only transport adds genuine provider tokens ONLY to this project's
// exact Firebase hosts. Authentication remains independent and unchanged.
function createFirebaseTransport({projectId='thousandth-chapter-dev',fetcher=(...args)=>globalThis.fetch(...args),now=Date.now,waitMs=1500,retryMs=30000,metric=()=>{}}={}){
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(projectId))throw Error('Invalid Firebase project.');
 let provider=null,pending=null,retryAt=0,epoch=0;
 function setProvider(next){
  if(next!==null&&typeof next!=='function')throw Error('Invalid App Check provider.');
  provider=next;pending=null;retryAt=0;epoch++;
 }
 function scoped(input){
  if(typeof input!=='string')return false;
  try{
   const url=new URL(input);
   if(url.protocol!=='https:'||url.username||url.password||url.port)return false;
   if(url.hostname==='us-central1-'+projectId+'.cloudfunctions.net')return /^\/[A-Za-z][A-Za-z0-9_-]{0,150}$/.test(url.pathname);
   const prefix='/v1/projects/'+projectId+'/databases/(default)/documents';
   return url.hostname==='firestore.googleapis.com'&&(url.pathname===prefix||url.pathname.startsWith(prefix+'/')||url.pathname.startsWith(prefix+':'));
  }catch{return false}
 }
 function valid(token){return typeof token==='string'&&token.length>=16&&token.length<=12000&&/^[A-Za-z0-9._-]+$/.test(token)}
 function aborted(){const e=Error('Request cancelled.');e.name='AbortError';throw e;}
 async function bounded(signal){
  if(!provider||now()<retryAt)return null;
  const current=epoch,source=provider;
  if(!pending){
   const job=Promise.resolve().then(source).then(value=>valid(value)?value:null,()=>null);
   pending=job;job.finally(()=>{if(pending===job)pending=null});
  }
  const job=pending;
  let timer,onAbort;
  try{
   const result=await Promise.race([job,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),waitMs)}),
    ...(signal?[new Promise(resolve=>{onAbort=()=>resolve(null);signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort()})]:[])]);
   if(signal?.aborted)aborted();
   if(epoch!==current)return null;
   if(!result){retryAt=now()+retryMs;if(pending===job)pending=null;}
   return result;
  }finally{clearTimeout(timer);if(onAbort)signal.removeEventListener('abort',onAbort)}
 }
 async function request(input,options={}){
  if(options.signal?.aborted)aborted();
  if(!provider||!scoped(input))return fetcher(input,options);
  const token=await bounded(options.signal);
  if(options.signal?.aborted)aborted();
  if(!token){metric('appCheck.tokenUnavailable');return fetcher(input,options)}
  const original=options.headers||{};
  let headers;
  if(typeof Headers!=='undefined'&&original instanceof Headers){
   headers=new Headers(original);headers.set('X-Firebase-AppCheck',token);
  }else{
   const entries=Array.isArray(original)?original:Object.entries(original);
   headers=Object.fromEntries(entries.filter(([k])=>String(k).toLowerCase()!=='x-firebase-appcheck'));
   headers['X-Firebase-AppCheck']=token;
  }
  metric('appCheck.tokenAttached');
  // Do not risk following a cross-site redirect with attestation metadata.
  return fetcher(input,{...options,headers,redirect:'error'});
 }
 return {request,setProvider,scoped};
}
const transport=createFirebaseTransport({metric:count});
const firebaseFetch=(...args)=>transport.request(...args);
const setAppCheckTokenProvider=provider=>transport.setProvider(provider);
module.exports={createFirebaseTransport,firebaseFetch,setAppCheckTokenProvider};
