import React,{useEffect,useState} from "react";
import {Linking,Platform,Alert} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {Label,Button} from "./ui";
import {betaCandidate} from "./releaseChannel";
import {Popup} from "./Popup";
import {policy} from "./providerPolicy";

const key="ttc:beta:temporary-lookup-notice:1";
const acknowledged=new Set();
let muted=false;
export function LookupNotice({screen,children=null}){
 const [state,set]=useState({screen,phase:"checking"});
 const done=!betaCandidate||muted||acknowledged.has(screen);
 useEffect(()=>{
  if(done)return;
  let active=true;
  async function check(){
   const seen=await AsyncStorage.getItem(key).catch(()=>null);
   if(!active)return;
   if(seen==="seen"){muted=true;set({screen,phase:"done"});return}
   const f=await policy();
   if(active)set({screen,phase:(!f.google||!f.open||!f.googleArt||!f.openArt||!f.publisherArt)?"show":"done"});
  }
  check().catch(()=>{if(active)set({screen,phase:"done"})});
  return ()=>{active=false};
 },[screen,done]);
 if(done||(state.screen===screen&&state.phase==="done"))return children;
 if(state.screen!==screen||state.phase==="checking")return null;
 function close(){acknowledged.add(screen);set({screen,phase:"done"})}
 function silence(){muted=true;close();AsyncStorage.setItem(key,"seen").catch(()=>{})}
 return <Popup title="Temporary change to book searches" close={close} actions={<>
   <Button small tone="soft" onPress={silence}>Don’t show again</Button>
   <Button small onPress={close}>Got it</Button>
  </>}>
  <Label bold>You can still scan and search.</Label>
  <Label>We’ve temporarily paused some book sources while we review permissions. You may see fewer matches or missing covers, even for books you found before.</Label>
  <Label>Your saved books and reading history are unchanged. You can still add a book manually.</Label>
  <Label>If we miss a book, send us its ISBN through Manage → Feedback &amp; Support.</Label>
 </Popup>;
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
