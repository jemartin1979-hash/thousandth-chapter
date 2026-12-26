import React,{useEffect,useState} from "react";
import {Linking,Platform,Alert} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {Label,Button} from "./ui";
import {betaCandidate} from "./releaseChannel";
import {Popup} from "./Popup";
import {policy} from "./providerPolicy";

// The acknowledgement applies to this notice revision across all screens.
// Preserve existing Don't Show Again choices from installed builds.
export const LOOKUP_NOTICE_KEY="ttc:beta:temporary-lookup-notice:1";
export function createLookupNoticeSession(storage,readPolicy){
 let dismissed=false,owner=null,pending=null;
 return {
  dismissed:()=>dismissed,
  check(){
   if(dismissed)return Promise.resolve(false);
   if(!pending)pending=(async()=>{
    const seen=await storage.getItem(LOOKUP_NOTICE_KEY).catch(()=>null);
    if(seen==="seen"){dismissed=true;return false}
    if(dismissed)return false;
    const f=await readPolicy();
    return !dismissed&&(!f.google||!f.open||!f.googleArt||!f.openArt||!f.publisherArt);
   })().catch(()=>false).finally(()=>{pending=null});
   return pending;
  },
  claim(token){if(dismissed||owner&&owner!==token)return false;owner=token;return true},
  release(token){if(owner===token)owner=null},
  dismiss(permanent){
   dismissed=true;owner=null;
   // The session choice takes effect synchronously even if storage is slow.
   // A single retry handles transient persistence errors without re-showing
   // the popup in this session or blocking a book search.
   if(permanent)return Promise.resolve().then(()=>storage.setItem(LOOKUP_NOTICE_KEY,"seen"))
    .catch(()=>storage.setItem(LOOKUP_NOTICE_KEY,"seen")).catch(()=>{});
   return Promise.resolve();
  }
 };
}
const noticeSession=createLookupNoticeSession(AsyncStorage,policy);
export function LookupNotice({screen,children=null}){
 const [state,set]=useState({screen,phase:"checking"});
 useEffect(()=>{
  if(!betaCandidate||noticeSession.dismissed()){set({screen,phase:"done"});return}
  let active=true;const token={};
  set({screen,phase:"checking"});
  noticeSession.check().then(show=>{
   if(active)set({screen,phase:show&&noticeSession.claim(token)?"show":"done"});
  });
  return ()=>{active=false;noticeSession.release(token)};
 },[screen]);
 if(!betaCandidate||noticeSession.dismissed()||(state.screen===screen&&state.phase==="done"))return children;
 if(state.screen!==screen||state.phase==="checking")return children;
 function close(permanent=false){void noticeSession.dismiss(permanent);set({screen,phase:"done"})}
 return <Popup title="Temporary change to book searches" close={()=>close(false)} actions={<>
   <Button small tone="soft" onPress={()=>close(false)}>Remind Me Later</Button>
   <Button small onPress={()=>close(true)}>Don’t Show Again</Button>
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
  <Label>{`Opens DuckDuckGo with “${q}”.\nTTC won’t import results.`}</Label>
 </>;
}
