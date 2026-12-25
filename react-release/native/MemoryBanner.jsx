import React,{useEffect,useState} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {HomeMemory} from "./LibraryMemories";
import {createMemoryDismissals} from "./memoryDismissal";
const session=createMemoryDismissals(AsyncStorage);
export function MemoryBanner({uid,day,memory,open}){
 const [,render]=useState(0);
 useEffect(()=>{
  let active=true;
  session.read(uid).then(()=>{if(active)render(n=>n+1)});
  return ()=>{active=false};
 },[uid]);
 const dismissed=session.peek(uid);
 // Do not flash a dismissed banner during the first local storage read.
 if(!memory||dismissed===undefined||dismissed===day)return null;
 return <HomeMemory memory={memory} open={open} dismiss={()=>{
   void session.dismiss(uid,day);render(n=>n+1);
 }}/>;
}
