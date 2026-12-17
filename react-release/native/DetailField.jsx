import React,{useState} from "react";
import {View,Text,Platform} from "react-native";
import {Label,useApp} from "./ui";

// Metadata always uses a stable left label/right value column, regardless of
// text length. Long prose notes alone retain a full-width paragraph.
export function DetailField({title,children,wide=false,identifier=false}){
 const {t}=useApp();
 return <View testID="detail-field" style={{borderTopWidth:1,borderTopColor:t.line,paddingTop:4,
  ...(wide?{gap:2}:{flexDirection:"row",alignItems:identifier?"center":"flex-start",gap:8})}}>
  <Label bold style={{fontSize:13,...(!wide?{width:identifier?"16%":"40%",flexShrink:0}:null)}}>{title}</Label>
  <View style={wide?undefined:{flex:1,minWidth:0,alignItems:"stretch",justifyContent:"center"}}>{children}</View>
 </View>;
}
// Use native balanced line breaking on Android, CSS balance on web, and
// measured natural line count on iOS. iOS's fallback partitions at word
// boundaries, balancing approximate character lengths; reject any partition
// that causes an extra visual line. Never truncate metadata.
export function balanceWords(value,lineCount){
 const words=String(value).trim().split(/\s+/);
 if(lineCount<2||lineCount>8||words.length<lineCount||words.length>120)return String(value);
 const target=(words.join(" ").length-(lineCount-1))/lineCount;
 const dp=Array.from({length:lineCount+1},()=>Array(words.length+1).fill(null));
 dp[0][0]={cost:0,parts:[]};
 for(let lines=1;lines<=lineCount;lines++)for(let end=lines;end<=words.length;end++){
  for(let start=lines-1;start<end;start++){
   const prior=dp[lines-1][start];if(!prior)continue;
   const part=words.slice(start,end).join(" "),cost=prior.cost+(part.length-target)**2;
   if(!dp[lines][end]||cost<dp[lines][end].cost)dp[lines][end]={cost,parts:[...prior.parts,part]};
  }
 }
 return dp[lineCount][words.length]?.parts.join("\n")||String(value);
}
export function DetailValue({value,wide=false,fontSize=13,grow=false}){
 const {t}=useApp(),raw=String(value??"");
 const [width,setWidth]=useState(0),[balance,setBalance]=useState(null);
 const measured=balance?.raw===raw&&balance?.width===width?balance:null;
 const useBalance=Platform.OS==="ios"&&!wide&&!raw.includes("\n");
 const displayed=useBalance&&measured?.text?measured.text:raw;
 const measure=event=>{
  if(!useBalance||!width)return;
  const count=event.nativeEvent.lines?.length||0;
  if(measured){
   if(measured.text&&count>measured.count)setBalance({raw,width,count,text:null});
   return;
  }
  if(count>1){const text=balanceWords(raw,count);setBalance({raw,width,count,text:text===raw?null:text});}
 };
 return <Text testID="detail-value" accessibilityLabel={raw} style={{color:t.ink,fontSize,textAlign:wide?"left":"right",
  ...(grow?{flex:1,minWidth:0}:null),...(Platform.OS==="web"&&!wide?{textWrap:"balance",overflowWrap:"anywhere"}:null)}}
  textBreakStrategy={wide?"highQuality":"balanced"} lineBreakStrategyIOS="standard"
  onLayout={useBalance?e=>setWidth(Math.round(e.nativeEvent.layout.width)):undefined} onTextLayout={useBalance?measure:undefined}>{displayed}</Text>;
}
