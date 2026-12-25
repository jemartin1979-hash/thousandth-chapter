// A dismissal is local to the account and local calendar day. No Firestore,
// provider requests, polling, or library record changes. Cache one read per
// active account session; storage failure still permits a session dismissal.
export function createMemoryDismissals(storage,maxEntries=8){
 const cache=new Map();
 const validUid=uid=>typeof uid==="string"&&/^[A-Za-z0-9_-]{1,150}$/.test(uid);
 const key=uid=>"ttc:memory:dismissed-day:v1:"+uid;
 const validDay=day=>typeof day==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(day);
 function entry(uid){
  if(!validUid(uid))return null;
  if(cache.has(uid)){const v=cache.get(uid);cache.delete(uid);cache.set(uid,v);return v;}
  const v={value:undefined,pending:null};cache.set(uid,v);
  while(cache.size>maxEntries)cache.delete(cache.keys().next().value);
  return v;
 }
 function peek(uid){return validUid(uid)?cache.get(uid)?.value:undefined;}
 function read(uid){
  const e=entry(uid);if(!e)return Promise.resolve("");
  if(e.value!==undefined)return Promise.resolve(e.value);
  if(!e.pending)e.pending=Promise.resolve().then(()=>storage.getItem(key(uid))).then(v=>{
   if(e.value===undefined)e.value=validDay(v)?v:"";return e.value;
  },()=>{if(e.value===undefined)e.value="";return e.value;}).finally(()=>{e.pending=null});
  return e.pending;
 }
 function dismiss(uid,day){
  const e=entry(uid);if(!e||!validDay(day))return Promise.resolve(false);
  e.value=day;return Promise.resolve().then(()=>storage.setItem(key(uid),day)).then(()=>true,()=>false);
 }
 return {peek,read,dismiss};
}
