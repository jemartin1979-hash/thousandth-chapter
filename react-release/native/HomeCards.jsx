import {Milestones,YearTitle} from "./GoalWidgets";
import React from "react";
import { View, Text, Pressable } from "react-native";
import { SymbolIcon } from "./Symbols";
import { useApp, Label, row, fill } from "./ui";
import {SHELF_PITCH} from "./shelfClock";
import { homeTileLabels } from "./rules";

import { goalMetrics } from "../port/metrics";

const short = { physical:"Owned\nPhysical", digital:"Owned\nDigital", arc:"ARC", reading:"Reading", lendable:"Lendable" };
const number = {fontVariant:["tabular-nums"], fontWeight:"800"};
export function HomeIcon({ name, size=23 }) {
  const { t } = useApp();
  return <SymbolIcon name={homeTileLabels[name] || name} color={t.accentInk} size={size}/>;
}
export function HomeCard({ title, children, onLongPress }) {
  const { t } = useApp();
  return (
    <View style={{ paddingHorizontal:7, paddingVertical:4, borderRadius:10, gap:2, backgroundColor:t.card }}>
      {title && <Pressable onLongPress={onLongPress}><Label bold style={{fontSize:17,lineHeight:20,includeFontPadding:false}}>{title}</Label></Pressable>}
      {children}
    </View>
  );
}
// A shelf's stationary heading occupies the same band as its moving progress
// indicators. The opaque, non-interactive mask covers only the heading width;
// covers stay below it and the existing scrolling strip controls every item.
// When no reading progress is available, use a single fixed heading and no
// empty moving band (including shared Reading rows that expose status only).
export function HomeShelfCard({title,children,count,showProgress=false}) {
  const {t}=useApp();
  const [band,setBand]=React.useState(22);
  const [viewport,setViewport]=React.useState(0);
  const overflow=showProgress&&viewport>0&&count*SHELF_PITCH>viewport;
  return <View style={{paddingHorizontal:7,paddingVertical:4,borderRadius:10,backgroundColor:t.card}}>
    <View testID="home-slider-layout" onLayout={e=>setViewport(e.nativeEvent.layout.width)} style={{position:"relative"}}>
      {!overflow&&<View testID="home-slider-fixed-heading" style={{minHeight:22,paddingBottom:2}}>
        <Label bold style={{fontSize:17,lineHeight:20,includeFontPadding:false}}>{title}</Label>
      </View>}
      {children(showProgress?(overflow?band:22):0)}
      {overflow&&<View testID="home-slider-heading-mask" pointerEvents="none"
        onLayout={e=>{const h=e.nativeEvent.layout.height;if(Number.isFinite(h)&&h>0)setBand(Math.max(22,Math.ceil(h)));}}
        style={{position:"absolute",top:0,left:0,maxWidth:"100%",zIndex:2,paddingRight:8,paddingBottom:2,minHeight:22,justifyContent:"center",backgroundColor:t.card}}>
        <Label bold style={{fontSize:17,lineHeight:20,includeFontPadding:false}}>{title}</Label>
      </View>}
    </View>
  </View>;
}
export function HomeTile({ name, count, onPress, onLongPress }) {
  const { t } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name==="shop"?"Before You Buy":homeTileLabels[name]+", "+count}
      onPress={onPress} onLongPress={onLongPress}
      style={({pressed})=>({ flexGrow:1, alignItems:"center", justifyContent:"center",
        minHeight:72, borderRadius:10, paddingVertical:2, paddingHorizontal:2, gap:0,
        backgroundColor:t.card, elevation:1, shadowColor:t.ink, shadowOffset:{width:0,height:1}, shadowRadius:2, shadowOpacity:0.08, opacity:pressed ? 0.75 : 1 })}>
      <HomeIcon name={name}/>
      <View style={{minHeight:26, justifyContent:"center"}}>
        <Label color={t.ink} style={{fontSize:12,lineHeight:13,includeFontPadding:false,
          fontWeight:"700",textAlign:"center"}}>{short[name] || homeTileLabels[name]}</Label>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{...number,color:t.ink,fontSize:19,
        lineHeight:21,includeFontPadding:false}}>{name==="shop"&&!count?"›":count.toLocaleString()}</Text>
    </Pressable>
  );
}
export function HomeGoal({pencil, children, editing, year, stepYear, physical, n, target, compact, blocked}) {
  const { t, open } = useApp();
  const {percent,pace} = goalMetrics(n,target,year);
  return (
    <View style={{backgroundColor:t.card,borderRadius:10,flexGrow:1}}>
    <View style={{paddingHorizontal:8,paddingVertical:6,gap:3}}>
    <View style={{paddingRight:26}}>
    {physical?<Label big style={{fontSize:compact?14:17}}>Library Milestones</Label>:<YearTitle compact={compact} year={year} step={stepYear}/>}
    </View>
    <Pressable accessibilityLabel={physical?"Library Milestones":year+" Reading Challenge"} disabled={editing} onPress={()=>!blocked?.current && open("My Goals",physical ? {} : {year})} accessibilityRole="button">
    {physical?<><Milestones home count={n}/></>:<>
    <View style={{...row,gap:2}}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{...fill,fontWeight:"700",color:t.ink,fontSize:compact?12:15}}>{n+(target?" / "+target:" · No Goal")}</Text>
      {!!pace&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={{flex:1.3,minWidth:0,textAlign:"center",fontWeight:"700",fontSize:compact?11:13,color:pace==="Behind Pace"?t.negative:t.positive}}>{pace}</Text>}
      {!!target&&<Text numberOfLines={1} adjustsFontSizeToFit style={{...fill,textAlign:"right",fontWeight:"700",color:t.ink,fontSize:compact?12:15}}>{percent}%</Text>}
    </View>
    <View style={{height:7,marginTop:5,borderRadius:4,overflow:"hidden",backgroundColor:t.line}}>
    <View style={{height:7,width:Math.min(100,percent)+"%",backgroundColor:t.accentFill}}/></View></>}
    </Pressable></View>
    {pencil && <View style={{position:"absolute",right:0,top:0}}>{pencil}</View>}
    {children}
    </View>
  );
}

