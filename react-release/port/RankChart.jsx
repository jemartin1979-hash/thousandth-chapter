import React from "react";
import {pillStyle,pillText} from "./actionStyle";
import { View, Text, Pressable, Modal, useWindowDimensions } from "react-native";
export function LightPill({t,children,onPress,label,selected,disabled}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:!!disabled,...(selected==null?{}:{selected})}} onPress={onPress} disabled={disabled}
 hitSlop={6} style={({pressed})=>pillStyle(t,{selected,disabled,pressed})}>
 <Text style={pillText(t)}>{children}</Text></Pressable>;
}
// Compare each horizontal ranking with its strongest entry, using the
// unrounded measure that determined the ranking. The percentage label
// still describes the actual share of the complete collection/report.
export function rankMagnitude(g){
 const n=Number(g.rankValue??g.count);
 return Number.isFinite(n)&&n>0?n:0;
}
export function rankScaleMax(ranked){
 return ranked.reduce((max,g)=>Math.max(max,rankMagnitude(g)),0);
}
export function rankFillPercent(g,max){
 return max>0?Math.min(100,100*rankMagnitude(g)/max):0;
}
export function rankValueLabel(g){
 const share=g.percent===0&&rankMagnitude(g)>0?"<1%":g.percent+"%";
 return share+" ("+g.count.toLocaleString()+")";
}
function RankLine({t,g,max}){
 const ref=React.useRef(null),[tip,setTip]=React.useState(null),[clipped,clip]=React.useState(false);
 const {width,height}=useWindowDimensions();
 const close=()=>setTip(null);
 const reveal=()=>ref.current?.measureInWindow((x,y,w,h)=>setTip({x,y,w,h}));
 const value=rankValueLabel(g), barWidth=rankFillPercent(g,max);
 return <View testID="genre-row" style={{flexDirection:"row",alignItems:"center",gap:4,minHeight:24}}>
 <Pressable ref={ref} collapsable={false} disabled={!clipped} accessibilityRole={clipped?"button":undefined} accessibilityLabel={g.name} onPress={reveal} style={{flex:30,minWidth:0,justifyContent:"center",minHeight:24}}>
 <Text accessible={false} pointerEvents="none" style={{position:"absolute",left:0,right:0,opacity:0,fontSize:12}} onTextLayout={e=>clip(e.nativeEvent.lines.length>1)}>{g.name}</Text>
 <Text numberOfLines={1} ellipsizeMode="tail" style={{fontSize:12,color:t.ink}}>{g.name}</Text>
 </Pressable>
 <View style={{flex:60,height:7,borderRadius:4,backgroundColor:t.line,minWidth:0}}>
 <View testID="genre-fill" style={{width:barWidth+"%",minWidth:barWidth>0?2:0,height:7,borderRadius:4,backgroundColor:g.color}}/>
 </View>
 <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{flex:10,minWidth:48,textAlign:"right",fontVariant:["tabular-nums"],fontWeight:"700",fontSize:11,color:t.ink}}>{value}</Text>
 {!!tip&&<Modal transparent visible onRequestClose={close}>
 <Pressable style={{flex:1}} onPress={close} accessibilityLabel="Dismiss label">
 <View pointerEvents="none" style={{position:"absolute",left:Math.max(8,Math.min(tip.x-5,width-160)),top:Math.max(8,Math.min(tip.y-5,height-100)),maxWidth:Math.min(width-16,340),backgroundColor:t.card,borderColor:t.green+"55",borderWidth:1,borderRadius:10,paddingHorizontal:12,paddingVertical:9,elevation:5,shadowColor:t.ink,shadowOffset:{width:0,height:2},shadowOpacity:.17,shadowRadius:7}}>
 <Text style={{fontSize:13,fontWeight:"600",color:t.ink}}>{g.name}</Text>
 </View></Pressable></Modal>}
 </View>;
}
export function RankChart({t,ranked,empty="No recorded information yet.",scaleMax=rankScaleMax(ranked),scale="top"}){
 return ranked.length?<View>
 <Text style={{fontSize:10,color:t.ink,opacity:.8,marginBottom:2}}>{scale==="total"?"Bars Relative To Total Collection":"Bars Relative To Top Result"}</Text>
 {ranked.map(g=><RankLine key={g.name} t={t} g={g} max={scaleMax}/>)}</View>:<Text style={{fontSize:12,color:t.ink}}>{empty}</Text>;
}
export function RankedSection({t,title,ranked,expandedTitle,empty,scale="top",total}){
 const [all,set]=React.useState(false);
 return <View style={{gap:5}}>
 <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:6}}>
 <Text style={{flex:1,minWidth:0,fontSize:17,fontWeight:"700",color:t.ink}}>{all&&expandedTitle?expandedTitle:title}</Text>
 {ranked.length>10&&<LightPill t={t} onPress={()=>set(!all)}>{all?"Show Less":"Show More"}</LightPill>}
 </View>
 <RankChart t={t} ranked={all?ranked:ranked.slice(0,10)} scale={scale} scaleMax={scale==="total"&&Number.isFinite(total)?total:rankScaleMax(ranked)} empty={empty}/>
 </View>;
}
