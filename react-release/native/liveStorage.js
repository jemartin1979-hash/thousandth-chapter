import {Platform} from "react-native";
import {files} from "../port/private";
let webDB;
async function database(){
 if(!globalThis.indexedDB)throw Error("Private storage is unavailable in this browser.");
 if(!webDB)webDB=new Promise((resolve,reject)=>{
   const req=indexedDB.open("ttc-react-live-journal-v1",1);
   req.onupgradeneeded=()=>req.result.createObjectStore("records");
   req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();webDB=null};resolve(db)};
   req.onerror=()=>{webDB=null;reject(Error("Library recovery storage unavailable."))};
   req.onblocked=()=>{reject(Error("Close the other app tab before retrying."));webDB=null};
 });
 return webDB;
}
async function record(key,value){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const writing=value!==undefined,tx=db.transaction("records",writing?"readwrite":"readonly"),store=tx.objectStore("records");
  const req=writing?store.put(value,key):store.get(key);
  tx.oncomplete=()=>resolve(writing?undefined:req.result??null);
  tx.onabort=tx.onerror=()=>reject(Error("Library recovery storage could not be saved."));
 });
}
export const liveFiles=Platform.OS==="web"?{read:key=>record(key),write:(key,value)=>record(key,value)}:files;
