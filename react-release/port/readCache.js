// One account-object-scoped read store for all remote read-only views.
// Never stores tokens, persists protected data, caches failures, or renews a
// security lease merely because a view remounted. A cancelled consumer cannot
// cancel other consumers, and invalidation fences late responses.
const {count}=require("./usage");
// Stored rows already passed JSON normalization on insertion. Duplicate
// containers only, keeping immutable image strings out of JSON buffers.
const {copyStartupSnapshot}=require("./startupResponsiveness");
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
function createReadCache({now=Date.now,maxEntries=160,maxBytes=64*1024*1024}={}){
 const sessions=new WeakMap();
 function session(account){
  if(!account?.uid||typeof account!=="object")throw Error("Sign in again.");
  let s=sessions.get(account);
  if(!s||s.uid!==account.uid){s={uid:account.uid,rows:new Map(),pending:new Map(),generations:new Map(),bytes:0};sessions.set(account,s)}
  return s;
 }
 function remove(s,k){const row=s.rows.get(k);if(row){s.bytes-=row.size;s.rows.delete(k)}}
 function invalidate(account,group){
  const s=sessions.get(account);if(!s)return;
  if(group)s.generations.set(group,(s.generations.get(group)||0)+1);
  for(const [k,v] of s.pending)if(!group||v.group===group){s.pending.delete(k);v.ctl.abort()}
  for(const [k,v] of s.rows)if(!group||v.group===group)remove(s,k);
  if(!group)sessions.delete(account);
 }
 function lookup(account,group,key){
  const s=session(account),k=JSON.stringify([group,key]),r=s.rows.get(k),t=now();
  if(!r||t<r.at||t>=r.until)return null;
  s.rows.delete(k);s.rows.set(k,r);
  return r;
 }
 function has(account,group,key){return !!lookup(account,group,key)}
 function peek(account,group,key){
  const r=lookup(account,group,key);
  return r?{value:copyStartupSnapshot(r.value),until:r.until}:null;
 }
 async function read(account,group,key,loader,{signal,ttl=90000,fresh=false,until}={}){
  if(signal?.aborted)throw Error("Request cancelled.");
  // A caller with its own grant must not read even a warm cache at or after expiry.
  const requireLease=()=>{if(until!==undefined&&(!Number.isFinite(until)||now()>=until))throw Error("Access grant expired. Refresh to continue.");};
  requireLease();
  const s=session(account),k=JSON.stringify([group,key]),generation=s.generations.get(group)||0;
  const current=()=>sessions.get(account)===s&&account.uid===s.uid&&(s.generations.get(group)||0)===generation;
  if(!fresh){const hit=peek(account,group,key);if(hit){
   count(group+".cacheHits");return hit.value;
  }}
  let p=s.pending.get(k);
  if(fresh&&p&&!p.fresh){s.pending.delete(k);p.ctl.abort();p=null;}
  if(!p){
   if(fresh)remove(s,k);
   const ctl=new AbortController(),job={group,ctl,fresh,users:0,ttl,until:until??Infinity};
   p=job;s.pending.set(k,job);
   job.task=Promise.resolve().then(()=>{
    count(group+".networkRequests");return loader(ctl.signal);
   }).then(value=>{
    if(ctl.signal.aborted||!current()||s.pending.get(k)!==job)throw Error("Request superseded.");
    const at=now(),expires=Math.min(at+job.ttl,job.until);
    if(value!==null&&value!==undefined&&expires>at){
     const json=JSON.stringify(value);
     if(json&&json.length<=maxBytes){
      remove(s,k);s.rows.set(k,{group,value:JSON.parse(json),size:json.length,at,until:expires});s.bytes+=json.length;
      // Reclaim expired entries before sacrificing any still-valid result.
      if(s.rows.size>maxEntries||s.bytes>maxBytes){
       for(const [id,row] of s.rows)if(at>=row.until||at<row.at)remove(s,id);
      }
      while(s.rows.size>maxEntries||s.bytes>maxBytes)remove(s,s.rows.keys().next().value);
     }
    }
    return value;
   }).finally(()=>{if(s.pending.get(k)===job)s.pending.delete(k)});
  }else{
   // Coalescing requests must not extend the strictest consumer cache lease.
   p.ttl=Math.min(p.ttl,ttl);p.until=Math.min(p.until,until??Infinity);
   count(group+".joined");
  }
  p.users++;
  let abort;
  try{
   const value=signal?await Promise.race([p.task,new Promise((_,reject)=>{abort=()=>reject(Error("Request cancelled."));signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort()})]):await p.task;
   if(signal?.aborted||!current())throw Error("Request cancelled.");
   requireLease();
   return copy(value);
  }finally{
   if(abort)signal.removeEventListener("abort",abort);
   if(--p.users===0&&s.pending.get(k)===p){s.pending.delete(k);p.ctl.abort()}
  }
 }
 return {read,peek,has,invalidate};
}
const pageReads=createReadCache();
module.exports={createReadCache,pageReads};
