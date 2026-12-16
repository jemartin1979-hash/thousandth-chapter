// Read former Capacitor IndexedDB records without changing, deleting or
// claiming any account data. Deliberately self-contained for the native
// WebView bridge. No network access, localStorage reads, or auth-token reads.
function readLegacyState(idb,uid,archive){
  if(!idb||typeof uid!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(uid))return Promise.reject(Error("Invalid recovery account."));
  const validArchive=a=>a&&["monthly","annual"].includes(a.plan)&&Number.isSafeInteger(a.endedAtMs)&&a.endedAtMs>0;
  const key=a=>"retained-v1:"+JSON.stringify([uid,a.plan,a.endedAtMs]);
  return new Promise((resolve,reject)=>{
    let done=false,connection,newDatabase=false;
    const finish=(error,value)=>{
      if(done)return;done=true;
      try{connection?.close()}catch{}
      if(error)reject(Error("Previous library storage could not be verified."));else resolve(value);
    };
    const empty=()=>({version:1,uid,mode:null,free:null,archive:null,priorArchive:null,pending:[],drafts:{}});
    const request=idb.open("thousandth-chapter");
    request.onupgradeneeded=()=>{newDatabase=true;request.transaction.abort()};
    request.onerror=()=>newDatabase?finish(null,empty()):finish(true);
    request.onblocked=()=>finish(true);
    request.onsuccess=()=>{
      connection=request.result;
      if(done){connection.close();return}
      try{
        if(!connection.objectStoreNames.contains("state")){finish(true);return}
        const tx=connection.transaction("state","readonly"),store=tx.objectStore("state"),value=empty();
        tx.oncomplete=()=>finish(null,value);
        tx.onerror=tx.onabort=()=>finish(true);
        function get(name,onValue){
          const r=store.get(name);
          r.onsuccess=()=>{try{onValue(r.result??null)}catch{try{tx.abort()}catch{}finish(true)}};
        }
        get("offline-v1:"+uid,record=>{
          if(record){
            if(!Array.isArray(record.pending)||record.draftsV122&&(typeof record.draftsV122!=="object"||Array.isArray(record.draftsV122)))throw Error("Invalid offline recovery record");
            value.pending=record.pending;value.drafts=record.draftsV122||{};
          }
        });
        get("free-library-v1:"+uid,record=>{value.free=record});
        if(validArchive(archive))get(key(archive),record=>{value.archive=record});
        get("mobile-mode-v1:"+uid,mode=>{
          value.mode=mode?{mode:mode.mode,archive:mode.archive||null,transfer:mode.transfer||null}:null;
          const old=mode?.transfer?.archive||mode?.archive;
          if(validArchive(old))get(key(old),record=>{value.priorArchive=record});
        });
      }catch{finish(true)}
    };
  });
}
function escapeScript(s){return s.replace(/<\//g,"<\\/")}
function buildPage(uid,archive){
 const code="("+require("./legacyScript.json")+")(indexedDB,"+JSON.stringify(uid)+","+JSON.stringify(archive??null)+").then(v=>send(JSON.stringify({ok:true,value:v})),()=>send(JSON.stringify({ok:false})));";
 return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; connect-src \'none\'; frame-src \'none\'"></head><body><script>function send(s){if(window.TTCLegacyResult)window.TTCLegacyResult.complete(s);else window.webkit.messageHandlers.ttcLegacyResult.postMessage(s)};'+escapeScript(code)+'</script></body></html>';
}
function validateLegacy(value,uid){
 if(value?.version!==1||value.uid!==uid||!Array.isArray(value.pending)||!value.drafts||typeof value.drafts!=="object"||Array.isArray(value.drafts))throw Error("Previous library recovery could not be verified.");
 const seen=new Set();
 function rows(records){if(!Array.isArray(records)||records.some(b=>!b||typeof b.id!=="string"||!b.id||b.id.includes("/")||seen.has(b.id)||(seen.add(b.id),false)))throw Error("Invalid recovered book identifiers.");seen.clear();}
 rows(value.pending);
 for(const field of ["free","archive","priorArchive"]){
   const record=value[field];if(record===null)continue;
   if(!record||typeof record.settings!=="object"||!record.settings||typeof record.revision!=="number")throw Error("Invalid previous library.");
   rows(record.books);if(record.staged)rows(record.staged.books);
 }
 return value;
}
module.exports={readLegacyState,buildPage,validateLegacy};
