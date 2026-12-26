// Quick Add controls workflow on this installation, never the account/library.
// Each signed-in account has its own local preference on this device/browser.
// One initial read per account session; no Firestore adapter or save journal.
const cache=new WeakMap();
function deviceQuickAdd(files,uid){
 if(!/^[a-zA-Z0-9_-]+$/.test(uid||""))return null;
 let accounts=cache.get(files);
 if(!accounts){accounts=new Map();cache.set(files,accounts)}
 if(accounts.has(uid))return accounts.get(uid);
 const key="ttc-device-quick-add-v1-"+uid;
 let state={ready:false,enabled:false,error:false},saved=null,loading,writing;
 const listeners=new Set();
 function publish(patch){
  state={...state,...patch};for(const listener of listeners)listener(state);
 }
 function flush(){
  if(writing)return writing;
  writing=Promise.resolve().then(async()=>{
   while(saved!==state.enabled){
    const value=state.enabled;
    try{await files.write(key,JSON.stringify(value))}
    catch{publish({error:true});return false}
    saved=value;
   }
   if(state.error)publish({error:false});
   return true;
  }).finally(()=>{writing=null});
  return writing;
 }
 function load(legacy){
  if(loading)return loading;
  loading=Promise.resolve().then(async()=>{
   let raw=null,failed=false;
   try{raw=await files.read(key)}catch{failed=true}
   // Adopt the legacy value from the already available snapshot exactly once.
   // Never query the cloud or remove the old field just for this migration.
   if(raw==="true"||raw==="false")saved=raw==="true";
   const initial=saved===null?legacy===true:saved;
   publish({ready:true,enabled:initial,error:failed});
   if(saved===null&&!failed)await flush();
   return state;
  });
  return loading;
 }
 function set(value){
  if(!state.ready)return Promise.resolve(false);
  value=value===true;
  if(value!==state.enabled)publish({enabled:value});
  // Persist only the latest desired toggle, serializing slow local writes.
  return state.error||saved!==value?flush():Promise.resolve(true);
 }
 const store={snapshot:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},load,set};
 accounts.set(uid,store);return store;
}
module.exports={deviceQuickAdd};
