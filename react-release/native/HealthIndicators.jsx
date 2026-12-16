import React from "react";
import {View} from "react-native";
import Svg,{Circle} from "react-native-svg";
import {Label,useApp} from "./ui";
export const scoreColor=score=>score<50?"#c84c4e":score<70?"#dc832e":score<90?"#d8ad39":"#319266";
export function ScoreRing({score,available=true,size=94}){
  const {t}=useApp(), length=2*Math.PI*41;
  return <View style={{width:size,height:size,alignItems:"center",justifyContent:"center"}}>
    <Svg width={size} height={size} viewBox="0 0 94 94" style={{position:"absolute"}}>
      <Circle cx={47} cy={47} r={41} stroke={t.line} strokeWidth={7} fill="none"/>
      <Circle cx={47} cy={47} r={41} stroke={scoreColor(score)} strokeWidth={7} fill="none" strokeLinecap="round" strokeDasharray={[length,length]} strokeDashoffset={length*(1-(available?score:0)/100)} rotation={-90} origin="47,47"/>
    </Svg>
    <Label bold style={{fontSize:Math.round(size*22/94)}}>{available?score+"%":"—"}</Label>
  </View>;
}
export function IssueCount({count,required}){
  return <Label bold color={count?(required?"#8e2532":"#613400"):"#195328"} style={{backgroundColor:count?(required?"#f5c9cd":"#ffdfb7"):"#e0f1da",borderRadius:5,minWidth:32,textAlign:"center",fontSize:11,paddingHorizontal:3}}>{count||"✓ 0"}</Label>;
}
