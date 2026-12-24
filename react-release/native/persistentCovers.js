// One private per-account cover cache in the app documents directory.
// Survives normal native updates; clearing app data/uninstall removes it.
// Only personal-library covers use it; shared/temporary results stay on the
// platform image cache so revoked grants do not populate persistent storage.
import React from "react";
import {allowedCover,visibleCover,coverKey,directOpenLibrary,subscribeProviderPolicy} from "./providerPolicy";
import {displayCoverReference,personalBook} from "./openLibraryCovers";
import {Platform} from "react-native";
import {count} from "../port/usage";
const pending=new Map(),queue=[];let active=0;
// A bounded session index retains resolved file URIs across component mounts.
// The on-disk files are still the single persistent cache, not a second copy.
const resolved=new Map();
const RETRY_MS=60000;
function lookup(key){
 const hit=resolved.get(key);
 return hit&&hit.expires>Date.now()?hit.uri:null;
}
function remember(key,uri,local=true){
 resolved.delete(key);
 resolved.set(key,{uri,expires:local?Infinity:Date.now()+RETRY_MS});
 while(resolved.size>MAX_COUNT)resolved.delete(resolved.keys().next().value);
 return uri;
}
function forgetFile(uri){
 for(const [key,hit] of resolved)if(hit.uri===uri)resolved.delete(key);
}
function pump(){while(active<4&&queue.length){active++;const job=queue.shift();job().finally(()=>{active--;pump()})}}
function schedule(fn){return new Promise((resolve,reject)=>{queue.push(async()=>{try{resolve(await fn())}catch(e){reject(e)}});pump()})}
const MAX_FILE=10*1024*1024,MAX_TOTAL=256*1024*1024,MAX_COUNT=1600;
function personal(account,data,book,display=false){
 return Platform.OS!=="web"&&/^[a-zA-Z0-9_-]+$/.test(account?.uid||"")&&
   typeof book?.cover==="string"&&/^https:\/\//i.test(book.cover)&&(display||!directOpenLibrary(book.cover))&&!/[\r\n]/.test(book.cover)&&
   personalBook(data?.books,book.id)?.cover===book.cover;
}
// Coalesce filesystem scans during a burst of new images.
const pruning=new Map();
function prune(dir,File,keep){
 const prior=pruning.get(dir.uri);
 if(prior){prior.keep=keep;return}
 const job={keep};pruning.set(dir.uri,job);
 setTimeout(()=>{pruning.delete(dir.uri);trim(dir,File,job.keep)},750);
}
function trim(dir,File,keep){
 try{
  const items=dir.list().filter(f=>f instanceof File&&/^[a-f0-9]{64}\.img$/.test(f.name));
  let total=items.reduce((n,f)=>n+(f.size||0),0),count=items.length;
  items.sort((a,b)=>(a.modificationTime||0)-(b.modificationTime||0));
  for(const f of items){
    if(total<=MAX_TOTAL&&count<=MAX_COUNT)break;
    if(f.uri===keep)continue;
    const size=f.size||0;f.delete();forgetFile(f.uri);total-=size;count--;
  }
 }catch{}
}
async function localCover(uid,url){
 const {File,Directory,Paths}=require("expo-file-system"),Crypto=require("expo-crypto");
 const hash=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,url);
 const dir=new Directory(Paths.document,"ttc-cover-cache-v1",uid);
 dir.create({intermediates:true,idempotent:true});
 const file=new File(dir,hash+".img");
 if(file.exists&&file.size>0&&file.size<=MAX_FILE){count("covers.diskHits");return file.uri;}
 // Only genuine downloads enter the limited-concurrency queue. A disk hit
 // must never wait behind unrelated slow cover servers.
 return schedule(async()=>{
 if(file.exists&&file.size>0&&file.size<=MAX_FILE){count("covers.diskHits");return file.uri;}
 if(file.exists){file.delete();forgetFile(file.uri);}
 const temp=new File(dir,hash+".part");
 try{
  if(temp.exists)temp.delete();
  if(!await allowedCover(url))return null;
  count("covers.downloads");await File.downloadFileAsync(url,temp,{idempotent:true});
  if(!temp.exists||!temp.size||temp.size>MAX_FILE)throw Error("Invalid cover size.");
  if(!visibleCover(url))return null;
  temp.move(file);
  prune(dir,File,file.uri);
  return file.uri;
 }finally{try{if(temp.exists&&temp.name.endsWith(".part"))temp.delete()}catch{}}
 });
}
// One decode at a time, including duplicate iOS carousel cells. A cold
// restart probes the thumbnail before touching the original or the network.
let decoder=Promise.resolve();
function thumbnail(uid,url,key){
 const hit=lookup(key);
 if(hit)return Promise.resolve(hit);
 if(!pending.has(key)){
  const task=makeThumbnail(uid,url).then(uri=>uri?remember(key,uri,uri!==url):null)
   .catch(()=>cached(uid,url)).finally(()=>pending.delete(key));
  pending.set(key,task);
 }
 return pending.get(key);
}
async function makeThumbnail(uid,url){
 const {File,Directory,Paths}=require("expo-file-system"),crypto=require("expo-crypto");
 const hash=await crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256,"thumb-v1:"+url);
 const dir=new Directory(Paths.document,"ttc-cover-cache-v1",uid);
 const target=new File(dir,hash+".img");
 if(target.exists&&target.size>0&&target.size<=MAX_FILE){count("covers.thumbnailHits");return target.uri}
 const original=await cached(uid,url);
 if(!original?.startsWith("file:"))return original;
 const work=decoder.then(async()=>{
  if(!visibleCover(url))return null;
  const {manipulateAsync,SaveFormat}=require("expo-image-manipulator");
  const result=await manipulateAsync(original,[{resize:{width:240}}],{format:SaveFormat.JPEG,compress:0.83});
  const temp=new File(result.uri);
  try{
   if(!visibleCover(url)||!temp.exists||!temp.size||temp.size>MAX_FILE)return original;
   if(target.exists)target.delete();
   temp.move(target);
   count("covers.thumbnails");prune(dir,File,target.uri);
   return target.uri;
  }finally{try{if(temp.uri===result.uri&&temp.exists)temp.delete()}catch{}}
 });
 decoder=work.catch(()=>{});
 return work;
}
function cached(uid,url){
 const key=uid+"|"+url;
 const hit=lookup(key);
 if(hit){count("covers.sessionHits");return Promise.resolve(hit);}
 if(!pending.has(key)){
  const task=localCover(uid,url).then(uri=>uri?remember(key,uri):null)
   .catch(()=>remember(key,url,false)).finally(()=>pending.delete(key));
  pending.set(key,task);
 }
 return pending.get(key);
}
// Read the existing private file for crop editing. Never trigger a download,
// refresh a cloud document, or use another account's cache for this operation.
export async function existingCoverForEdit(account,data,book){
 if(!personal(account,data,book))return null;
 const uid=account.uid,url=book.cover,key=uid+"|"+url;
 try{
  const {File,Directory,Paths}=require("expo-file-system");
  const valid=file=>file.exists&&file.size>0&&file.size<=MAX_FILE;
  const warm=lookup(key);
  if(warm?.startsWith("file:")&&valid(new File(warm)))return warm;
  const Crypto=require("expo-crypto");
  const hash=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,url);
  const dir=new Directory(Paths.document,"ttc-cover-cache-v1",uid);
  const file=new File(dir,hash+".img");
  if(valid(file))return remember(key,file.uri);
 }catch{}
 return null;
}
export function useCachedCover(account,data,book,allowIO=true,small=false){
 // Existing personal references can be restored at display time without
 // modifying them, using the same direct-only policy as newly chosen covers.
 // Display files stay private. Editing still excludes provider images.
 // Local/embedded photos remain visible. Remote references cannot trigger
 // normalization, disk queues, policy requests or image loads before paint.
 const raw=book?.cover,remote=!!coverKey(raw);
 const url=React.useMemo(()=>allowIO?displayCoverReference(book,data):remote?null:raw,[allowIO,remote,raw,book,data?.books]);
 const eligible=React.useMemo(()=>allowIO&&!!url&&personal(account,data,book,true)&&
   (url===raw||directOpenLibrary(url)),[allowIO,url,raw,account?.uid,data?.books,book?.id]);
 small=small&&directOpenLibrary(url);
 const enabled=eligible,uid=account?.uid||"";
 const key=enabled?(small?"thumb:":"")+uid+"|"+url:null;
 const permitted=visibleCover(url);
 const [current,setCurrent]=React.useState(null);
 // Consult the resolved index during render, not after an effect or async
 // disk probe. Returning to Home therefore starts with the same local image.
 const warm=key?lookup(key):null;
 React.useEffect(()=>{
  if(!key||warm||!permitted)return;
  let alive=true;
  const task=small?thumbnail(uid,url,key):cached(uid,url);
  task.then(uri=>{if(alive&&uri)setCurrent({key,uri})});
  return ()=>{alive=false};
 },[key,uid,url,permitted]);
 const uri=!enabled?url:current?.key===key?current.uri:warm;
 const fail=()=>{
  if(uri&&uri!==url){
    try{const {File}=require("expo-file-system");const f=new File(uri);if(f.exists)f.delete()}catch{}
    forgetFile(uri);
    // Do not hammer the cover server on repeated tab switches after a corrupt
    // or missing file. Try the platform's URL cache; a later mount can retry.
    remember(key,url,false);
    setCurrent({key,uri:url});return true;
  }
  return false;
 };
 // The original provider URL remains the source even when the disk cache returns a file.
 const check=coverKey(url)?url:uri;
 const visible=visibleCover(check);
 const [,refresh]=React.useReducer(n=>n+1,0);
 React.useEffect(()=>{
  if(!check||!coverKey(check))return;
  let alive=true;
  let lastVisible=visible;
  const update=()=>{if(!alive)return;const next=visibleCover(check);if(next!==lastVisible){lastVisible=next;refresh();}};
  const unsubscribe=subscribeProviderPolicy(update);
  if(!visible)allowedCover(check).then(update);
  return ()=>{alive=false;unsubscribe()};
 },[check,visible]);
 return {uri:visible?uri:null,sourceUrl:url,fail};
}


