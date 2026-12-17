import React from "react";
import {View,Image} from "react-native";
import {Label,useApp,row,fill} from "./ui";
import {SignInMethodIcon} from "./SignInMethodIcon";
export const memberEmailTemplates=[
 ["welcome","Welcome to the Beta"],["setup","Finish Library Setup"],["signin","Sign-In Help"],["checkin","Beta Check-In"]
];
export function formatActivity(value){
 if(!Number.isSafeInteger(value)||value<=0)return "Not recorded";
 return new Date(value).toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
}
const markers={complete:["✓","Onboarding complete"],skipped:["S","Entered app after skipping setup"],incomplete:["✕","Onboarding incomplete"],unknown:["?","Onboarding status not recorded"]};
function DateRow({title,value}){
 return <View style={{...row,alignItems:"flex-start",gap:4}}>
  <Label bold style={{fontSize:12,flexShrink:0}}>{title}</Label>
  <Label style={{...fill,minWidth:0,fontSize:12,textAlign:"right"}}>{formatActivity(value)}</Label>
 </View>;
}
export function AdminMemberDetails({member}){
 const {t}=useApp(),p=member.profile,name=[p?.firstName,p?.lastName].filter(Boolean).join(" ");
 const photo=typeof p?.photo==="string"&&p.photo.length<=24000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p.photo)?p.photo:null;
 const [mark,description]=markers[member.onboarding]||markers.unknown;
 const color=member.onboarding==="complete"?t.positive:member.onboarding==="incomplete"?t.negative:member.onboarding==="skipped"?(t.dark?"#78B8FF":"#276AC1"):t.ink;
 const initials=(p?.firstName?.[0]||member.email?.[0]||"?")+(p?.lastName?.[0]||"");
 const methods=Array.isArray(member.signInMethods)?["Email","Apple","Google"].filter(m=>member.signInMethods.includes(m)):null;
 return <View style={{gap:4}}>
  <View style={{...row,alignItems:"center"}}>
    {photo?<Image accessibilityLabel={"Profile photo · "+(name||member.email)} source={{uri:photo}} style={{width:50,height:50,borderRadius:25}}/>:
      <View style={{width:50,height:50,borderRadius:25,backgroundColor:t.line,alignItems:"center",justifyContent:"center"}}><Label bold>{initials.toUpperCase()}</Label></View>}
    <View style={{...fill,minWidth:0,gap:2}}>
      {!!name&&<Label bold>{name}</Label>}
      <Label bold={!name} style={{fontSize:13}}>{member.email||member.uid}</Label>
      {methods===null?<Label style={{fontSize:11}}>Sign-in methods unavailable</Label>:<View style={{...row,gap:7}}>
       {methods.map(method=><View key={method} accessible accessibilityLabel={method+" sign-in"}><SignInMethodIcon method={method} color={t.ink} size={19}/></View>)}
      </View>}
    </View>
    <View accessible accessibilityLabel={description} style={{alignItems:"center",justifyContent:"center",width:29,height:29}}><Label bold color={color} style={{fontSize:23}}>{mark}</Label></View>
  </View>
  <DateRow title="Last Active" value={member.lastActiveAtMs}/>
  {!member.lastActiveAtMs&&!!member.lastSignInAtMs&&<DateRow title="Last Sign-In" value={member.lastSignInAtMs}/>}
  <DateRow title="Last Book Added / Edited" value={member.lastBookAtMs}/>
 </View>;
}
