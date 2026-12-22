import React,{useEffect,useState} from "react";
import {Linking,Platform,Alert} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {Label,Button} from "./ui";
import {betaCandidate} from "./releaseChannel";
import {policy} from "./providerPolicy";

const key="ttc:beta:temporary-lookup-notice:1";
let dismissed=false;
export function LookupNotice(){
 const [visible,show]=useState(false);
 useEffect(()=>{
  let active=true;
  if(betaCandidate&&!dismissed)Promise.all([policy(),AsyncStorage.getItem(key).catch(()=>null)]).then(([f,seen])=>{
    if(active&&!dismissed&&!seen&&(!f.google||!f.open||!f.publisherArt))show(true);
  });
  return ()=>{active=false};
 },[]);
 if(!visible)return null;
 return <>
  <Label bold>Temporary beta change</Label>
  <Label>We’ve paused some book sources while we review permissions. Scans and searches may find fewer matches or covers. Your saved books and reading history are unchanged. You can still enter details manually.</Label>
  <Button small onPress={()=>{dismissed=true;show(false);AsyncStorage.setItem(key,"seen").catch(()=>{})}}>Got it</Button>
 </>;
}
export function OnlineBookSearch({query}){
 const q=String(query||"").trim().slice(0,180);
 if(!q)return null;
 async function open(){
  try{
   const url="https://duckduckgo.com/?q="+encodeURIComponent("book "+q);
   if(Platform.OS==="web")window.open(url,"_blank","noopener,noreferrer");
   else await Linking.openURL(url);
  }catch{Alert.alert("Couldn’t open the browser","You can still enter book details manually.")}
 }
 return <>
  <Button onPress={open}>Find Book Info Online</Button>
  <Label>Opens DuckDuckGo with “{q}”. TTC won’t import results.</Label>
 </>;
}
