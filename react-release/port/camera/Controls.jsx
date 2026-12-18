import React from "react";
import {View,Text,Pressable} from "react-native";
import Svg,{Path,Circle} from "react-native-svg";
export const cameraRow={flexDirection:"row",alignItems:"center",gap:5};
const glyphs={filter:"M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",close:"M6 6l12 12M18 6L6 18",flash:"M13 2L4 14h7l-1 8 10-13h-7z",off:"M4 4l16 16M13 2L9 7m-3 4-2 3h7l-1 8 4-5m3-4 3-4h-7l1-7",light:"M8 3h8v5l2 3v8H6v-8l2-3zM6 11h12m-6 2v4",auto:"M5 18 12 5l7 13M8 13h8",search:"M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0",scan:"M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M7 7v10m3-10v10m4-10v10m3-10v10",manual:"M4 20h4L20 8l-4-4L4 16zM14 6l4 4",series:"M4 4h5v16H4zM11 4h4v16h-4zM17 5l3-1 3 15-3 1z"};
export function Glyph({name,color="white",size=21}){
 return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={glyphs[name]||glyphs.close} stroke={color} fill="none" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/></Svg>;
}
export function CameraIcon({name,label,onPress,active,disabled,badge}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
  hitSlop={9} style={{width:32,height:32,borderRadius:16,backgroundColor:"#16131baa",alignItems:"center",justifyContent:"center",opacity:disabled?.5:1}}>
  <Glyph name={name} size={18} color={active?"#ffd478":"white"}/>{badge&&<Text style={{position:"absolute",right:5,bottom:3,color:"white",fontSize:9,fontWeight:"700"}}>{badge}</Text>}
 </Pressable>;
}
export function useCameraZoom(device){
 const neutral=device?.neutralZoom||1,min=device?.minZoom||neutral,max=device?.maxZoom||neutral;
 const clamp=x=>Math.min(max,Math.max(min,x));
 const [zoom,set]=React.useState(neutral),gesture=React.useRef(null),last=React.useRef(0);
 React.useEffect(()=>set(clamp(neutral)),[device?.id,neutral,min,max]);
 const distance=ts=>ts?.length===2?Math.hypot(ts[0].pageX-ts[1].pageX,ts[0].pageY-ts[1].pageY):0;
 const move=e=>{const d=distance(e.nativeEvent.touches);if(!d){gesture.current=null;return;}last.current=Date.now();if(!gesture.current)gesture.current={d,zoom};else set(clamp(gesture.current.zoom*d/gesture.current.d));};
 return {zoom:clamp(zoom),neutral,min,max,choose:n=>set(clamp(n*neutral)),gestures:{onTouchStart:move,onTouchMove:move,onTouchEnd:()=>{if(gesture.current)last.current=Date.now();gesture.current=null},onTouchCancel:()=>{gesture.current=null;last.current=Date.now()}},canFocus:()=>Date.now()-last.current>250};
}
export function ZoomPresets({control}){
 const {zoom,neutral,min=neutral,max,choose}=control,presets=[.5,1,2,3].filter(n=>n*neutral>=min-.001&&n*neutral<=max+.001);
 return <View style={{...cameraRow,justifyContent:"center"}}>
 {presets.map(n=><Pressable key={n} accessibilityRole="button" accessibilityLabel={n+"× zoom"} onPress={()=>choose(n)} hitSlop={7} style={{minWidth:34,minHeight:26,borderRadius:13,justifyContent:"center",alignItems:"center",backgroundColor:Math.abs(zoom/neutral-n)<.08?"#ffffffdc":"#16131baa"}}><Text style={{fontSize:12,fontWeight:"700",color:Math.abs(zoom/neutral-n)<.08?"#242126":"white"}}>{n}×</Text></Pressable>)}
 </View>;
}
