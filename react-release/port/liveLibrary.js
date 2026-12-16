// Beta candidate only. Existing beta Firestore schema, no migrations, write masks,
// server update-time preconditions, single atomic commit and durable uncertain-save journal.
const {readCloudSnapshot,fields}=require("./review");
const {deadline}=require("./deadline");
const {Buffer}=require("buffer");
const clone=x=>JSON.parse(JSON.stringify(x));
function canonical(x){return Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const bytes=x=>Buffer.byteLength(JSON.stringify(x),"utf8");
const safeId=x=>typeof x==="string"&&x.length>0&&x.length<=1500&&!x.includes("/")&&![".",".."].includes(x)&&!/^__.*__$/.test(x);
const mask=k=>"`"+k.replace(/\\/g,"\\\\").replace(/`/g,"\\`")+"`";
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
function unmask(path){return path.slice(1,-1).replace(/\\(.)/g,"$1")}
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
async function commitFirestore(user,writes,guard){
 guard();const token=await deadline(()=>user.getIdToken());guard();
 return deadline(async signal=>{
  guard();
  const response=await fetch("https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents:commit",{
   method:"POST",signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({writes})
  });
  if(!response.ok){
   const error=Error([409,412].includes(response.status)?"This library changed on another device. Refresh before editing again.":"Cloud save could not be completed ("+response.status+").");
   error.rejected=[400,401,403,404,409,412,413].includes(response.status);
   throw error;
  }
  const result=await response.json();
  if(!Array.isArray(result.writeResults)||result.writeResults.length!==writes.length)throw Error("Cloud save could not be confirmed.");
  return result.writeResults;
 },30000);
}
const localFields=data=>Object.fromEntries(Object.entries(data||{}).filter(([k])=>!["books","settings","years","alerts","revision","privateImport"].includes(k)));
const locks=new Set();
async function openLiveLibrary({auth,allowed,files,defaults={},report=()=>{},prepare=()=>{},signal,read=readCloudSnapshot,commit=commitFirestore,checkAccess=async()=>{},checkBookChanges=async()=>{},getBookGrant=()=>null,makeRevision}){
 const user=auth.currentUser,uid=user?.uid;
 rootFor(uid);
 if(user.isAnonymous||user.emailVerified!==true||!allowed(uid))throw Error("Verified Premium sign-in required.");
 const key="ttc-live-v1-"+uid;if(locks.has(key))throw Error("Library already open.");locks.add(key);
 let closed=false,busy=false,revision=1,state,docs,local={},pending=null,loadedAt=0,cursor=null,cache=null;
 function guard(){if(closed||auth.currentUser!==user||!allowed(uid)||signal?.aborted)throw Error("Library access ended.");}
 function close(){closed=true;if(!busy)locks.delete(key)}
 function snapshot(){guard();const next=clone({...state,...local,settings:{...defaults,...state.settings},revision});prepare(next);return next}
 function persist(localData,receipt){return files.write(key,JSON.stringify({uid,local:localData,pending:receipt}))}
 async function saveCache(){
  if(!cursor)return;
  const record={uid,cursor:{...cursor,count:state.books.length},documents:[...docs.values()]};
  await files.write(key+"-snapshot",JSON.stringify(record));cache=record;
 }
 async function load(force=false){
  guard();const result=await read(user,guard,report,signal,{grant:getBookGrant(),cache:force||pending?null:cache});guard();state=clone(result.data);docs=new Map(result.documents);cursor=result.cursor||null;loadedAt=Date.now();bookMap(state.books);
  if(cursor)await saveCache();else if(cache){await files.write(key+"-snapshot","");cache=null;}
 }
 try{
  guard();const raw=await files.read(key);guard();
  if(raw!==null){const record=JSON.parse(raw);if(record.uid!==uid||!record.local||typeof record.local!=="object")throw Error("Invalid account-specific sync record.");local=localFields(record.local);pending=record.pending||null}
  try{const saved=await files.read(key+"-snapshot");if(saved)cache=JSON.parse(saved)}catch{}
  await load(!!pending);
  if(pending){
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
   if(receiptState(pending.writes,docs)==="applied"){local=localFields(pending.local);await persist(local,null);pending=null}
  }
  signal=undefined;
 }catch(e){close();throw e}
 async function refreshCloud(force=false){
  guard();if(busy||pending||(!force&&Date.now()-loadedAt<300000))return null;
  busy=true;try{await checkAccess("refresh");await load(force);revision++;return snapshot()}finally{busy=false;if(closed)locks.delete(key)}
 }
 async function edit(expected,change,scanId,operation){
  guard();if(busy||expected!==revision)throw Error("Library changed. Reopen and try again.");
  if(pending)throw Error("An earlier cloud save must be reviewed before saving again.");
  // Restore/import/reset need a server-compatible backup transaction and review.
  if(operation)throw Error("Bulk restore and recovery are not enabled in this release candidate. Your cloud library is unchanged.");
  busy=true;
  try{
   const before=clone({...state,...local,settings:{...defaults,...state.settings}}),next=clone(before);
   prepare(next);if(change(next)?.then)throw Error("Library edits must be synchronous.");
   const final=clone(next),writes=planWrites(uid,before,final,docs,makeRevision),newLocal=localFields(final);
   if(!writes.length){await persist(newLocal,null);guard();local=newLocal;state=final;revision++;return snapshot()}
   await checkAccess();guard();await checkBookChanges(before,final);guard();
   const receipt={writes,local:newLocal,at:Date.now()};
   await persist(local,receipt);pending=receipt;guard();
   let result;
   try{result=await commit(user,writes,guard);guard();applyReceipt(docs,writes,result)}
   catch(e){
    if(e.rejected){await persist(local,null);pending=null;throw e}
    throw Error("Cloud save could not be confirmed. Your pending changes are retained. Reopen the library to review them.");
   }
   // Persist receipt-updated raw documents and the still-conservative feed checkpoint
   // before clearing the uncertain-save journal. A marker may arrive later.
   state=final;await saveCache();guard();
   await persist(newLocal,null);guard();
   pending=null;local=newLocal;revision++;
   return snapshot();
  }finally{busy=false;if(closed)locks.delete(key)}
 }
 function pendingSave(){return pending?{status:receiptState(pending.writes,docs),count:pending.writes.length}:null}
 async function resolvePending(choice){
  guard();if(busy||!pending)throw Error("No pending save to review.");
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
 return {snapshot,edit,readingSession,refreshCloud,resolvePending,pendingSave,close};
}
module.exports={openLiveLibrary,planWrites,receiptState,applyReceipt,rootFor,commitFirestore};
