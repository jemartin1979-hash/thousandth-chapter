// Beta candidate only. Existing beta Firestore schema, no migrations, write masks,
const {firebaseFetch}=require("./firebaseTransport");
// server update-time preconditions, single atomic commit and durable uncertain-save journal.
const {readCloudSnapshot,fields}=require("./review");
const {deadline}=require("./deadline");
const {cachedLibrary}=require("./startupCache");
const {copyStartupSnapshot}=require("./startupResponsiveness");
const {Buffer}=require("buffer");
const {readSnapshot,writeSnapshot}=require("./snapshotStorage");
const {readLaunchIndex,writeLaunchIndex}=require("./launchIndex");
const clone=copyStartupSnapshot;
// Compare JSON-shaped data directly so even photo strings never get copied
// into temporary serialized buffers during unchanged-record detection.
function equal(a,b){
 if(a===b)return true;
 if(typeof a==="number"&&!Number.isFinite(a))a=null;
 if(typeof b==="number"&&!Number.isFinite(b))b=null;
 if(a===b)return true;
 if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>equal(v??null,b[i]??null));
 const keys=Object.keys(a).filter(k=>a[k]!==undefined),other=Object.keys(b).filter(k=>b[k]!==undefined);
 return keys.length===other.length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}
const bytes=x=>Buffer.byteLength(JSON.stringify(x),"utf8");
const safeId=x=>typeof x==="string"&&x.length>0&&x.length<=1500&&!x.includes("/")&&![".",".."].includes(x)&&!/^__.*__$/.test(x);
const mask=k=>/^[_a-zA-Z][_a-zA-Z0-9]*$/.test(k)?k:"`"+k.replace(/\\/g,"\\\\").replace(/`/g,"\\`")+"`";
function encode(value,prior,raw){
 if(raw!==undefined&&equal(value,prior))return raw;
 if(value===null)return {nullValue:null};
 if(typeof value==="string")return {stringValue:value};
 if(typeof value==="boolean")return {booleanValue:value};
 if(typeof value==="number"&&Number.isFinite(value))return Number.isSafeInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return {arrayValue:{values:value.map((x,i)=>encode(x,prior?.[i],raw?.arrayValue?.values?.[i]))}};
 if(value&&typeof value==="object"){
  if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error("Unsupported library value.");
  return {mapValue:{fields:Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v,prior?.[k],raw?.mapValue?.fields?.[k])]))}};
 }
 throw Error("Unsupported library value.");
}
function encodeFields(after,before={},raw={}){
 return Object.fromEntries(Object.entries(after).filter(([,v])=>v!==undefined).map(([k,v])=>[k,encode(v,before[k],raw[k])]));
}
function rootFor(uid){if(typeof uid!=="string"||!/^[a-zA-Z0-9_-]+$/.test(uid))throw Error("Invalid account.");return "projects/thousandth-chapter-dev/databases/(default)/documents/users/"+uid}
function bookMap(rows){
 if(!Array.isArray(rows))throw Error("Invalid library.");
 const result=new Map();
 for(const b of rows){if(!safeId(b?.id)||result.has(b.id))throw Error("Invalid or duplicate book ID.");result.set(b.id,b)}
 return result;
}
function writeDiff(name,before,after,docs,writes){
 if(equal(before,after))return;
 const doc=docs.get(name);
 if(before===undefined&&doc)throw Error("Record already exists. Refresh your library.");
 if(before!==undefined&&!doc) {
   // Missing preference documents seed defaults; an absent document may be created.
   if(!name.includes("/preferences/"))throw Error("Missing cloud record. Refresh your library.");
 }
 if(doc&&!doc.updateTime)throw Error("Missing cloud revision.");
 const currentDocument=doc?{updateTime:doc.updateTime}:{exists:false};
 if(after===undefined){
  if(doc)writes.push({delete:name,currentDocument});
  return;
 }
 if(bytes(after)>850000)throw Error("A record is too large. Reduce photo sizes before saving.");
 if(!doc){
  writes.push({update:{name,fields:encodeFields(after)},currentDocument});
  return;
 }
 const keys=[...new Set([...Object.keys(before||{}),...Object.keys(after)])].filter(k=>!equal(before?.[k],after[k]));
 if(!keys.length)return;
 const updated=Object.fromEntries(keys.filter(k=>after[k]!==undefined).map(k=>[k,encode(after[k],before?.[k],doc.fields[k])]));
 writes.push({update:{name,fields:updated},updateMask:{fieldPaths:keys.map(mask)},currentDocument});
}
function archiveParts(rows){
 const result=[];let page=[],size=0;
 for(const r of rows){const n=bytes(r)+128;if(n>750000)throw Error("A reading is too large to archive.");if(size+n>750000){result.push(page);page=[];size=0}page.push(r);size+=n}
 if(page.length)result.push(page);
 return result;
}
function archiveWrites(root,before,after,docs,writes,makeRevision){
 const oldYears=before.years||{},newYears=after.years||{};
 for(const y of new Set([...Object.keys(oldYears),...Object.keys(newYears)])){
  if(!/^\d{4}$/.test(y))throw Error("Invalid reading year.");
  const a=oldYears[y],b=newYears[y];if(equal(a,b))continue;
  if(!b)throw Error("Saved reading years cannot be removed by this update.");
  if(b.year!==Number(y)||!["pending","locked","unlocked","editable"].includes(b.state)||!Array.isArray(b.rows))throw Error("Invalid reading year archive.");
  const name=root+"/readingYears/"+y,meta=docs.get(name);
  if(a&&!meta)throw Error("Missing reading year revision.");
  const revision=makeRevision();
  const pages=archiveParts(b.rows);
  const {rows,...values}=b;
  const record={...values,year:Number(y),revision,parts:pages.length};
  writeDiff(name,meta?fields(meta.fields):undefined,record,docs,writes);
  for(let i=0;i<Math.max(pages.length,a?.parts||0);i++){
    const part=name+"/pages/"+i,p=docs.get(part);
    if(i<(a?.parts||0)&&!p)throw Error("Reading year page missing.");
    writeDiff(part,p?fields(p.fields):undefined,i<pages.length?{revision,rows:pages[i]}:undefined,docs,writes);
  }
  after.years[y]={...record,rows};
 }
}
function planWrites(uid,before,after,docs,makeRevision=()=>Date.now()+"-"+Math.random().toString(36).slice(2)){
 const root=rootFor(uid),writes=[],old=bookMap(before.books),next=bookMap(after.books);
 for(const id of new Set([...old.keys(),...next.keys()]))writeDiff(root+"/books/"+id,old.get(id),next.get(id),docs,writes);
 writeDiff(root+"/preferences/library",before.settings,after.settings,docs,writes);
 writeDiff(root+"/preferences/notifications",before.alerts||{},after.alerts||{},docs,writes);
 archiveWrites(root,before,after,docs,writes,makeRevision);
 if(writes.length>400||bytes({writes})>8000000)throw Error("Too many changes in one operation. Use a smaller batch; nothing was uploaded.");
 return writes;
}
// Verify that this exact atomic write took effect using typed Firestore fields,
// without assuming that a timeout meant it failed. Refuse to replay on conflict.
// Keep compatibility with pending journals from builds that quoted every field.
function unmask(path){return path.startsWith("`")?path.slice(1,-1).replace(/\\(.)/g,"$1"):path}
function receiptState(writes,docs){
 const done=writes.every(w=>{
  const doc=docs.get(w.delete||w.update.name);
  if(w.delete)return !doc;
  if(!doc)return false;
  const keys=w.updateMask?.fieldPaths.map(unmask)||Object.keys(w.update.fields);
  return keys.every(k=>equal(doc.fields[k],w.update.fields[k]));
 });
 if(done)return "applied";
 const unchanged=writes.every(w=>{
  const doc=docs.get(w.delete||w.update.name),pre=w.currentDocument;
  return pre.exists===false?!doc:doc?.updateTime===pre.updateTime;
 });
 return unchanged?"retryable":"conflict";
}
function applyReceipt(docs,writes,results){
 if(!Array.isArray(results)||results.length!==writes.length)throw Error("Cloud save receipt incomplete.");
 for(let i=0;i<writes.length;i++){
  const w=writes[i],r=results[i],name=w.delete||w.update.name;
  if(w.delete)continue;
  if(!r||typeof r.updateTime!=="string")throw Error("Cloud save receipt incomplete.");
 }
 // Only mutate the in-memory baseline after all receipts have been validated.
 for(let i=0;i<writes.length;i++){
  const w=writes[i],name=w.delete||w.update.name;
  if(w.delete){docs.delete(name);continue}
  const f={...(docs.get(name)?.fields||{})};
  if(w.updateMask){for(const key of w.updateMask.fieldPaths.map(unmask)){if(Object.hasOwn(w.update.fields,key))f[key]=w.update.fields[key];else delete f[key]}}
  else Object.assign(f,w.update.fields);
  docs.set(name,{name,fields:f,updateTime:results[i].updateTime});
 }
}
const conflictMessage="This library changed on another device. Your edit is still open. Reopen the library to review the latest changes before trying again.";
async function commitError(response){
 let code="";
 try{
  const status=(await response.json())?.error?.status;
  if(["INVALID_ARGUMENT","FAILED_PRECONDITION","ABORTED","ALREADY_EXISTS","NOT_FOUND","PERMISSION_DENIED","UNAUTHENTICATED","RESOURCE_EXHAUSTED","UNAVAILABLE","DEADLINE_EXCEEDED","INTERNAL","UNKNOWN","OUT_OF_RANGE","UNIMPLEMENTED","DATA_LOSS","CANCELLED"].includes(status))code=status;
 }catch{}
 // Firestore can return FAILED_PRECONDITION as HTTP 400, not just 409/412.
 // Never expose the server message, which can include private field values.
 const conflict=["FAILED_PRECONDITION","ABORTED","ALREADY_EXISTS","NOT_FOUND"].includes(code)||
   (!code&&[409,412].includes(response.status));
 const ambiguous=!code&&response.status===400;
 const message=conflict?conflictMessage:
  code==="INVALID_ARGUMENT"?"The cloud rejected these changes. They have not been saved. Reference: TTC-SAVE-001.": 
  "Cloud save could not be completed. Your changes have not been confirmed. Reference: TTC-SAVE-003.";
 const error=Error(message);
 error.rejected=[400,401,403,404,409,412,413].includes(response.status);
 error.accessDenied=[401,403].includes(response.status)||["PERMISSION_DENIED","UNAUTHENTICATED"].includes(code);
 error.conflict=error.rejected&&conflict;
 error.ambiguous=ambiguous;
 error.code=code;
 return error;
}
async function commitFirestore(user,writes,guard){
 guard();const token=await deadline(()=>user.getIdToken());guard();
 return deadline(async signal=>{
  guard();
  const response=await firebaseFetch("https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents:commit",{
   method:"POST",signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify({writes})
  });
  if(!response.ok)throw await commitError(response);
  const result=await response.json();
  if(!Array.isArray(result.writeResults)||result.writeResults.length!==writes.length)throw Error("Cloud save could not be confirmed.");
  return result.writeResults;
 },30000);
}
// Exact affected-document reads only after a definite/possible revision
// conflict. No extra reads on a normal save or on an invalid payload.
async function readAffectedDocuments(user,writes,guard){
 const names=[...new Set(writes.map(w=>w.delete||w.update.name))],found=new Map();
 guard();const token=await deadline(()=>user.getIdToken());guard();
 for(let i=0;i<names.length;i+=30){
  const documents=names.slice(i,i+30),expected=new Set(documents);
  const rows=await deadline(async signal=>{
   guard();
   const r=await firebaseFetch("https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents:batchGet",{
    method:"POST",signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=utf-8"},body:JSON.stringify({documents})});
   if(!r.ok)throw Error("Unable to check the affected cloud records.");
   return r.json();
  },30000);
  guard();
  if(!Array.isArray(rows))throw Error("Incomplete cloud revision check.");
  for(const row of rows){
   const d=row.found,name=d?.name||row.missing;
   if(!expected.delete(name)||d&&(typeof d.updateTime!=="string"||!d.fields)||(!d&&!row.missing))throw Error("Invalid cloud revision check.");
   if(d)found.set(name,d);
  }
  if(expected.size)throw Error("Incomplete cloud revision check.");
 }
 return found;
}
// Only rebase existing masked book/preference updates, never creation,
// deletion or linked archive writes. Compare typed fields as sent to Firestore.
function canRebase(writes,uid){
 const root=rootFor(uid)+"/";
 return writes.length>0&&writes.every(w=>w.update?.name?.startsWith(root)&&w.updateMask?.fieldPaths?.length&&
  typeof w.currentDocument?.updateTime==="string"&&
  (/^books\/[^/]+$/.test(w.update.name.slice(root.length))||
   ["preferences/library","preferences/notifications"].includes(w.update.name.slice(root.length))));
}
function rebaseMaskedWrites(writes,baseline,latest){
 let stale=false;const rebased=[];
 for(const w of writes){
  const name=w.update.name,before=baseline.get(name),remote=latest.get(name);
  if(!before||!remote||!remote.updateTime)return null;
  if(before.updateTime!==remote.updateTime)stale=true;
  const paths=[];
  for(const path of w.updateMask.fieldPaths){
   const key=unmask(path),wanted=w.update.fields[key],current=remote.fields[key];
   // Another device may already have applied the exact requested value.
   if(equal(current,wanted))continue;
   if(!equal(current,before.fields[key]))return null;
   paths.push(mask(key));
  }
  if(paths.length)rebased.push({...w,update:{...w.update,fields:Object.fromEntries(paths.map(unmask).filter(k=>Object.hasOwn(w.update.fields,k)).map(k=>[k,w.update.fields[k]]))},
   updateMask:{fieldPaths:paths},currentDocument:{updateTime:remote.updateTime}});
 }
 return stale?rebased:null;
}
function mergeAffected(data,uid,affected,docs,defaults){
 const next=clone(data),root=rootFor(uid)+"/";
 for(const w of affected){
  const name=w.update.name,path=name.slice(root.length),doc=docs.get(name);
  if(!doc)throw Error("Unable to confirm the saved cloud record.");
  const values=fields(doc.fields);
  if(path==="preferences/library")next.settings={...defaults,...values};
  else if(path==="preferences/notifications")next.alerts=values;
  else {
   const id=path.slice("books/".length),i=next.books.findIndex(b=>b.id===id);
   if(i<0)throw Error("Unable to confirm the saved book.");
   delete values.priority;delete values.condition;
   next.books[i]={...values,id};
  }
 }
 return next;
}
const localFields=data=>Object.fromEntries(Object.entries(data||{}).filter(([k])=>!["books","settings","years","alerts","revision","privateImport"].includes(k)));
const locks=new Set();
async function openLiveLibrary({auth,allowed,files,defaults={},report=()=>{},prepare=()=>{},signal,read=readCloudSnapshot,commit=commitFirestore,checkAccess=async()=>{},checkBookChanges=async()=>{},readAffected=readAffectedDocuments,getBookGrant=()=>null,makeRevision,cacheOnly=false,onDownload}){
 const user=auth.currentUser,uid=user?.uid;
 rootFor(uid);
 if(user.isAnonymous||user.emailVerified!==true||!allowed(uid))throw Error("Verified Premium sign-in required.");
 const key="ttc-live-v1-"+uid;if(locks.has(key))throw Error("Library already open.");locks.add(key);
 let closed=false,busy=false,revision=1,state,docs,local={},pending=null,loadedAt=0,cursor=null,cache=null,cacheManifest=null,initializing=cacheOnly,compact=false,indexToken=null;
 function guard(){if(closed||auth.currentUser!==user||!allowed(uid)||signal?.aborted)throw Error("Library access ended.");}
 function close(){closed=true;if(!busy)locks.delete(key)}
 function snapshot(){guard();const next=clone({...state,...local,settings:{...defaults,...state.settings},revision});prepare(next);return next}
 function persist(localData,receipt){return files.write(key,JSON.stringify({uid,local:localData,pending:receipt}))}
 async function saveCache(){
  const record={schema:1,uid,snapshotBuild:onDownload?.build,count:state.books.length,cursor:cursor?{...cursor,count:state.books.length}:null,documents:[...docs.values()]};
  cacheManifest=await writeSnapshot(files,key+"-snapshot",record,cache,cacheManifest,guard);cache=record;
  // Optional local accelerator. Its failure never changes the committed
  // raw cache or turns a successful book save into a cloud failure.
  try{indexToken=await writeLaunchIndex(files,key+"-snapshot",cacheManifest,state,indexToken,guard)}catch{}
 }
 let damaged=false;
 async function load(force=false){
  guard();
  // Preferences are fetched on every sync. Validate the same account, complete
  // snapshot and server grant before relying on incremental reconciliation.
  const prefix=rootFor(uid)+"/books/";
  const names=pending?.writes.map(w=>w.delete||w.update.name);
  let verifyIds;
  if(read===readCloudSnapshot&&cache&&names?.length&&names.every(n=>(n.startsWith(prefix)&&safeId(n.slice(prefix.length)))||n===rootFor(uid)+"/preferences/library"||n===rootFor(uid)+"/preferences/notifications")){
   try{cachedLibrary(uid,cache);verifyIds=names.filter(n=>n.startsWith(prefix)).map(n=>n.slice(prefix.length))}catch{}
  }
  const result=await read(user,guard,report,signal,{grant:getBookGrant(),onDownload,priorBuild:cacheManifest?.snapshotBuild||"unknown",
   bootstrapCause:pending&&!verifyIds?"pendingSave":force&&!verifyIds?"forced":damaged&&!cache?"cacheUnreadable":null,
   cache:verifyIds?cache:force||pending?null:cache,verifyIds});guard();state=clone(result.data);docs=new Map(result.documents);cursor=result.cursor||null;loadedAt=Date.now();bookMap(state.books);
  await saveCache();
 }
 function validatePending(){
  if(!pending)return;
   const root=rootFor(uid)+"/";
   function allowedPath(w){
     const name=w.delete||w.update?.name||"";
     if(!name.startsWith(root)||!w.currentDocument||(!w.update&&!w.delete))return false;
     const path=name.slice(root.length),parts=path.split("/");
     return (parts.length===2&&parts[0]==="books"&&safeId(parts[1]))||
       ["preferences/library","preferences/notifications"].includes(path)||
       (parts[0]==="readingYears"&&/^\d{4}$/.test(parts[1])&&(parts.length===2||parts.length===4&&parts[2]==="pages"&&/^\d+$/.test(parts[3])));
   }
   if(!Array.isArray(pending.writes)||!pending.writes.length||pending.writes.length>400||bytes({writes:pending.writes})>8000000||pending.writes.some(w=>!allowedPath(w)))throw Error("Invalid pending save.");
 }
 async function reconcilePending(){
  if(pending&&receiptState(pending.writes,docs)==="applied"){local=localFields(pending.local);await persist(local,null);pending=null;}
 }
 try{
  // Both records are local, account-scoped, and validated together before
  // displaying anything. Read concurrently rather than serially on startup.
  guard();const manifestRead=cacheOnly?files.read(key+"-snapshot").catch(()=>null):Promise.resolve(undefined);
  const [raw,launch,eager,manifestRaw]=await Promise.all([files.read(key),cacheOnly?manifestRead.then(value=>readLaunchIndex(files,key+"-snapshot",uid,value)):Promise.resolve(null),cacheOnly?Promise.resolve(null):readSnapshot(files,key+"-snapshot",uid).catch(()=>{damaged=true;return {record:null,manifest:null}}),manifestRead]);guard();
  if(raw!==null){const record=JSON.parse(raw);if(record.uid!==uid||!record.local||typeof record.local!=="object")throw Error("Invalid account-specific sync record.");local=localFields(record.local);pending=record.pending||null}
  validatePending();
  if(cacheOnly&&launch){
   // Present only the compact index while retaining the full repository
   // fence. No raw parts, Cloud API or uncertain receipt can be applied here.
   state=launch.data;compact=true;indexToken=launch.token;bookMap(state.books);
  }else{
   const saved=eager||await readSnapshot(files,key+"-snapshot",uid,manifestRaw).catch(()=>{damaged=true;return {record:null,manifest:null}});guard();
   cache=saved.record;cacheManifest=saved.manifest;
   if(cacheOnly){
    if(!cache)throw Object.assign(Error("No safe startup snapshot."),{cacheMiss:true});
    const result=cachedLibrary(uid,cache);
    state=result.data;docs=result.documents;cursor=result.cursor;bookMap(state.books);
   }else await load(!!pending);
  }
  if(!cacheOnly)await reconcilePending();
  if(!cacheOnly)signal=undefined;
 }catch(e){close();throw e}
 let hydration=null;
 async function hydrateStartup(){
  guard();if(!initializing)return null;
  if(hydration)return hydration;
  hydration=(async()=>{
   if(compact){
    // Hydrate the exact authoritative raw part documents before any edit or
    // cloud reconciliation. No cursor is derived from the preview index.
    const saved=await readSnapshot(files,key+"-snapshot",uid);guard();
    if(!saved.record)throw Error("Local startup snapshot unavailable.");
    const result=cachedLibrary(uid,saved.record);bookMap(result.data.books);
    cache=saved.record;cacheManifest=saved.manifest;state=result.data;docs=result.documents;cursor=result.cursor;compact=false;
    return snapshot();
   }
   // One-time backfill for existing installations, after the first visible
   // frame. It is local only and uses the current validated raw manifest.
   try{indexToken=await writeLaunchIndex(files,key+"-snapshot",cacheManifest,state,indexToken,guard)}catch{}
   return null;
  })().finally(()=>{hydration=null});
  return hydration;
 }
 async function syncStartup(){
  guard();if(!initializing)return snapshot();
  if(busy)throw Error("Library synchronization is in progress.");
  busy=true;try{if(compact)await hydrateStartup();guard();await checkAccess("startup");guard();await load(false);guard();await reconcilePending();guard();initializing=false;signal=undefined;revision++;return snapshot()}
  finally{busy=false;if(closed)locks.delete(key)}
 }
 async function refreshCloud(force=false){
  guard();if(initializing||busy||pending||(!force&&Date.now()-loadedAt<300000))return null;
  busy=true;try{await checkAccess("refresh");await load(force);revision++;return snapshot()}finally{busy=false;if(closed)locks.delete(key)}
 }
 async function edit(expected,change,scanId,operation){
  guard();if(initializing)throw Error("Reconnect to finish checking library access before saving.");if(busy||expected!==revision)throw Error("Library changed. Reopen and try again.");
  if(pending)throw Error("An earlier cloud save must be reviewed before saving again.");
  // Restore/import/reset need a server-compatible backup transaction and review.
  if(operation)throw Error("Bulk restore and recovery are not enabled in this release candidate. Your cloud library is unchanged.");
  busy=true;
  try{
   const before={...state,...local,settings:{...defaults,...state.settings}},next=clone(before);
   prepare(next);if(change(next)?.then)throw Error("Library edits must be synchronous.");
   let final=clone(next);let writes=planWrites(uid,before,final,docs,makeRevision);const newLocal=localFields(final);
   if(!writes.length){await persist(newLocal,null);guard();local=newLocal;state=final;revision++;return snapshot()}
   await checkAccess("own-write");guard();await checkBookChanges(before,final);guard();
   let receipt={writes,local:newLocal,at:Date.now()};
   await persist(local,receipt);pending=receipt;guard();
   const unknown=()=>Error("Cloud save could not be confirmed. Your pending changes are retained. Reopen the library to review them.");
   const reject=async e=>{
    await persist(local,null);pending=null;
    // A definite denial invalidates the client's authorization decision. Never
    // retry the rejected operation; keep the original error and editor draft.
    if(e.accessDenied)try{guard();await checkAccess("denied")}catch{}
    throw e;
   };
   try{const result=await commit(user,writes,guard);guard();applyReceipt(docs,writes,result)}
   catch(e){
    if(!e.rejected)throw unknown();
    // A stale updateTime is not a lost acknowledgement. Re-read only the
    // affected documents, then retry once if our changed fields are untouched.
    if(!(e.conflict||e.ambiguous)||!canRebase(writes,uid))await reject(e);
    const affected=writes;
    let latest,rebased,working,merged;
    try{
     latest=await readAffected(user,affected,guard);guard();
     rebased=rebaseMaskedWrites(affected,docs,latest);
     if(!rebased)throw Error(e.conflict?conflictMessage:e.message);
     working=new Map(docs);
     for(const [name,doc] of latest)working.set(name,doc);
     const preview=new Map(working);
     applyReceipt(preview,rebased,rebased.map(()=>({updateTime:"preview"})));
     merged=mergeAffected(final,uid,affected,preview,defaults);
     const remoteBefore=mergeAffected(before,uid,affected,working,defaults);
     await checkBookChanges(remoteBefore,merged);guard();
    }catch(reason){await reject(reason)}
    if(rebased.length){
     receipt={...receipt,writes:rebased};
     await persist(local,receipt);pending=receipt;guard();
     try{const result=await commit(user,rebased,guard);guard();applyReceipt(working,rebased,result)}
     catch(reason){if(reason.rejected)await reject(reason);throw unknown()}
    }
    docs=working;
    final=merged;
   }
   // Persist receipt-updated raw documents and the still-conservative feed checkpoint
   // before clearing the uncertain-save journal. A marker may arrive later.
   state=final;await saveCache();guard();
   await persist(newLocal,null);guard();
   pending=null;local=newLocal;revision++;
   return snapshot();
  }finally{busy=false;if(closed)locks.delete(key)}
 }
 function pendingSave(){return !initializing&&pending?{status:receiptState(pending.writes,docs),count:pending.writes.length}:null}
 async function resolvePending(choice){
  guard();if(initializing||busy||!pending)throw Error("No pending save to review.");
  busy=true;try{
   await checkAccess("refresh");await load(true);const result=receiptState(pending.writes,docs);
   if(result==="applied"){local=localFields(pending.local);await persist(local,null);pending=null}
   else if(choice==="retry"&&result==="retryable"){
    // Recheck lending status on replay too; a loan may have opened while
    // the save was unconfirmed without changing the book document.
    const preview=new Map(docs),bookRoot=rootFor(uid)+"/books/";
    applyReceipt(preview,pending.writes,pending.writes.map(()=>({updateTime:"preview-only"})));
    const books=[...preview.values()].filter(d=>d.name.startsWith(bookRoot)).map(d=>({...fields(d.fields),id:d.name.slice(bookRoot.length)}));
    await checkBookChanges(state,{...state,books});guard();
    const response=await commit(user,pending.writes,guard);guard();applyReceipt(docs,pending.writes,response);
    local=localFields(pending.local);await load(true);await persist(local,null);pending=null;
   }else if(choice==="discard"){
    // Preserve rejected or conflicting drafts for recovery rather than deleting the only copy.
    await files.write(key+"-rejected-"+pending.at,JSON.stringify({uid,pending}));await persist(local,null);pending=null;
   }else throw Error("The library changed on another device. The pending change was not overwritten.");
   revision++;return snapshot();
  }finally{busy=false;if(closed)locks.delete(key)}
 }
 function readingSession(options,onSaved){
  const current=snapshot();return {...options,books:current.books,async save(day,answer,book,updated){
   const result=await edit(current.revision,d=>{if(book){const index=d.books.findIndex(b=>b.id===book.id);if(index<0||updated?.id!==book.id)throw Error("Reopen the reading log.");d.books[index]=updated}d.settings.readingAnswers={...d.settings.readingAnswers,[day]:answer}});
   guard();onSaved(result);
  }}
 }
 return {snapshot,edit,readingSession,refreshCloud,resolvePending,pendingSave,close,...(cacheOnly?{syncStartup,hydrateStartup,isCompactStartup:()=>compact}:null)};
}
module.exports={openLiveLibrary,planWrites,receiptState,applyReceipt,rootFor,commitFirestore,readAffectedDocuments,rebaseMaskedWrites};


