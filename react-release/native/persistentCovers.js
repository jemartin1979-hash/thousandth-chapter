// One private per-account cover cache in the app documents directory.
// Survives normal native updates; clearing app data/uninstall removes it.
// Only personal-library covers use it; shared/temporary results stay on the
// platform image cache so revoked grants do not populate persistent storage.
import React from "react";
import {Platform} from "react-native";
import {count} from "../port/usage";
const pending=new Map(),queue=[];let active=0;
function pump(){while(active<4&&queue.length){active++;const job=queue.shift();job().finally(()=>{active--;pump()})}}
function schedule(fn){return new Promise((resolve,reject)=>{queue.push(async()=>{try{resolve(await fn())}catch(e){reject(e)}});pump()})}
const MAX_FILE=10*1024*1024,MAX_TOTAL=256*1024*1024,MAX_COUNT=1600;
function personal(account,data,book){
 return Platform.OS!=="web"&&/^[a-zA-Z0-9_-]+$/.test(account?.uid||"")&&
   typeof book?.cover==="string"&&/^https:\/\//i.test(book.cover)&&!/[\r\n]/.test(book.cover)&&
   Array.isArray(data?.books)&&data.books.some(b=>b.id===book.id&&b.cover===book.cover);
}
function prune(dir,File,keep){
 try{
  const items=dir.list().filter(f=>f instanceof File&&/^[a-f0-9]{64}\.img$/.test(f.name));
  let total=items.reduce((n,f)=>n+(f.size||0),0),count=items.length;
  items.sort((a,b)=>(a.modificationTime||0)-(b.modificationTime||0));
  for(const f of items){
    if(total<=MAX_TOTAL&&count<=MAX_COUNT)break;
    if(f.uri===keep)continue;
    const size=f.size||0;f.delete();total-=size;count--;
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
 if(file.exists)file.delete();
 const temp=new File(dir,hash+".part");
 try{
  if(temp.exists)temp.delete();
  count("covers.downloads");await File.downloadFileAsync(url,temp,{idempotent:true});
  if(!temp.exists||!temp.size||temp.size>MAX_FILE)throw Error("Invalid cover size.");
  temp.move(file);
  prune(dir,File,file.uri);
  return file.uri;
 }finally{try{if(temp.exists&&temp.name.endsWith(".part"))temp.delete()}catch{}}
}
function cached(uid,url){
 const key=uid+"|"+url;
 if(!pending.has(key)){
  const task=schedule(()=>localCover(uid,url)).catch(()=>url).finally(()=>pending.delete(key));
  pending.set(key,task);
 }
 return pending.get(key);
}
export function useCachedCover(account,data,book){
 const enabled=personal(account,data,book),uid=account?.uid||"",url=book?.cover;
 const key=enabled?uid+"|"+url:null;
 const [current,setCurrent]=React.useState(null);
 React.useEffect(()=>{
  if(!key)return;
  let alive=true;
  cached(uid,url).then(uri=>{if(alive)setCurrent({key,uri})});
  return ()=>{alive=false};
 },[key,uid,url]);
 const uri=!enabled?url:current?.key===key?current.uri:null;
 const fail=()=>{
  if(uri&&uri!==url){
    try{const {File}=require("expo-file-system");const f=new File(uri);if(f.exists)f.delete()}catch{}
    setCurrent({key,uri:url});return true;
  }
  return false;
 };
 return {uri,fail};
}
