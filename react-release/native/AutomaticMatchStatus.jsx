import React from "react";
import {View} from "react-native";
import {Label,Button,useApp,row,fill} from "./ui";
import {useAutomaticMatch,localConnectedScore} from "./automaticMatch";
import {identity} from "./matchConfidence";
function Score({title,score}){
 const {t}=useApp();
 if(!score)return null;
 const green=score===100,color=green?t.positive:score>=75?(t.dark?"#FFD477":"#926000"):t.negative;
 return <View style={{...row,gap:5,alignItems:"flex-start"}}>
  <View style={fill}><Label style={{fontSize:13}}>{title}</Label>
  <Label style={{fontSize:11}} color={color}>{green?"Automatically Linked":"Verification Required"}</Label></View>
  <Label bold color={color}>{score}%</Label>
 </View>;
}
export function AutomaticMatchStatus({book,sharedRows=[],showRefresh=false}){
 const {account,startupPending,limited,readOnly}=useApp();
 const enabled=!startupPending&&!limited&&!readOnly;
 const {value,error,refresh}=useAutomaticMatch(account,book,enabled);
 const connected=localConnectedScore(book,sharedRows);
 if(!identity(book))return <Label style={{fontSize:13}}>Add a title and author to check matching.</Label>;
 const matched=!!value?.catalogScore||!!value?.otherScore||!!connected;
 return <View style={{gap:5}}>
  <Score title="TTC Catalog" score={value?.catalogScore}/>
  <Score title="Connected Library Match" score={connected}/>
  <Score title={value?.otherScore===100?"Matched with another user's library":"Possible match with another user's library"} score={value?.otherScore}/>
  {!matched&&<Label style={{fontSize:13}}>{error?"Matching status unavailable.":value?"No Matching Edition Confirmed":"Automatic matching is pending."}</Label>}
  {showRefresh&&<Button compact tone="soft" onPress={refresh} disabled={!enabled}>Refresh Automatic Matching</Button>}
 </View>;
}
