import React,{useEffect,useRef,useState} from "react";
import {View,Platform,Linking,ActivityIndicator,Pressable} from "react-native";
import {Card,Label,Button,row,fill,useApp} from "./ui";
import {Popup} from "./Popup";
import {betaCandidate} from "./releaseChannel";
import {releaseIdentity,releaseLabel} from "./releaseIdentity";
import {checkPublishedRelease,updateNotice} from "../port/updateCheck";
const distribution={
 android:"Open Google Play to install the update from the existing testing track.",
 ios:"Open TestFlight to install the update from your existing tester invitation.",
 web:"Reload this page to load the latest web release."
};
export function ApplicationUpdates({direct=false}){
 const {t}=useApp(),[visible,show]=useState(false),[result,setResult]=useState(null),[loading,wait]=useState(false);
 const pending=useRef(null),installed=releaseIdentity(),notice=updateNotice(result);
 const close=()=>{pending.current?.abort();pending.current=null;show(false);wait(false);};
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function check(){
  show(true);setResult(null);
  if(!betaCandidate){setResult({status:"review"});return;}
  pending.current?.abort();
  const controller=new AbortController();pending.current=controller;wait(true);
  try{const next=await checkPublishedRelease(installed,{signal:controller.signal});if(pending.current===controller)setResult(next);}
  catch{if(pending.current===controller&&!controller.signal.aborted)setResult({status:"error"});}
  finally{if(pending.current===controller){pending.current=null;wait(false);}}
 }
 async function updateNow(){
  if(Platform.OS==="web"){globalThis.location?.reload?.();return;}
  const url=Platform.OS==="ios"?"https://apps.apple.com/app/testflight/id899247664":"https://play.google.com/store/apps/details?id=com.thethousandthchapter.app";
  try{await Linking.openURL(url)}catch{setResult(v=>({...v,storeError:true}))}
 }
 return <>
  {direct?<Pressable accessibilityRole="button" accessibilityLabel="Check for Updates" disabled={loading} onPress={check} style={{...row,minHeight:48,borderTopWidth:1,borderColor:t.line,paddingVertical:6}}><View style={fill}><Label bold style={{fontSize:15}}>Check for Updates</Label><Label style={{fontSize:12}}>{releaseLabel(installed)}</Label></View><Label color={t.accentInk}>↻</Label></Pressable>:<Card title="Application Updates" gap={3}><View style={row}><Label style={fill}>{releaseLabel(installed)}</Label><Button small onPress={check}>Check for Updates</Button></View></Card>}
  {visible&&<Popup title="Application Updates" close={close}>
   <Label>Installed version: {installed.version}</Label>
   <Label>Installed TTC build: {installed.build||"Unavailable"}</Label>
   {Platform.OS==="android"&&installed.nativeBuild!==null&&<Label>Android version code: {installed.nativeBuild}</Label>}
   {loading?<View style={row}><ActivityIndicator color={t.green}/><Label>Checking for updates…</Label></View>:result&&<>
    {!!result.version&&<Label>Latest published version: {result.version}{result.build?" · Build "+result.build:""}</Label>}
    {result.status==="current"&&<Label color={t.positive} bold>You’re up to date.</Label>}
    {result.status==="version"&&<Label>You’re on the published version. The release service does not list a verified build for this channel yet.</Label>}
    {result.status==="newer"&&<Label>Your installed build is newer than the published release.</Label>}
    {notice&&<><Label color={t.positive} bold>{notice.headline}</Label>{notice.description&&<Label>{notice.description}</Label>}<Label>{distribution[Platform.OS]}</Label>
     {result.storeError&&<Label>{Platform.OS==="ios"?"Open TestFlight manually to update.":"Open Google Play manually to update."}</Label>}
    </>}
    {result.status==="error"&&<Label color={t.negative}>Couldn’t check for updates. Please try again.</Label>}
    {result.status==="review"&&<Label>This is a private review build. Use the same channel that supplied it to install an update.</Label>}
   </>}
   {notice?<View testID="update-action-row" style={{...row,alignItems:"stretch",flexWrap:"nowrap"}}>
    <View style={fill}><Button onPress={updateNow}>Update Now</Button></View>
    <View style={fill}><Button onPress={close}>{notice.dismissLabel}</Button></View>
   </View>:<View style={row}>{result?.status==="error"&&<Button onPress={check}>Retry</Button>}<Button onPress={close}>Close</Button></View>}
  </Popup>}
 </>;
}
