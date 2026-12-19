import React from "react";
import {View} from "react-native";

// Use only narrow native views on top of the photo. In particular, do
// not mount an SVG canvas/mask over the iOS editor: even a transparent
// canvas can obscure the native Image on affected devices.
export function cropSegments(points,width,height){
 return points.map((p,i)=>{
  const b=points[(i+1)%points.length],x=p.x*width,y=p.y*height,bx=b.x*width,by=b.y*height;
  return {x,y,bx,by,length:Math.hypot(bx-x,by-y),rotation:Math.atan2(by-y,bx-x)*180/Math.PI};
 });
}
export default function NativeCropOutline({points,width,height,selected,edgeHandles=false}){
 const segments=cropSegments(points,width,height);
 return <>
  {segments.map(({x,y,bx,by,length,rotation},i)=><View key={"edge"+i} pointerEvents="none" testID="native-crop-edge"
   style={{position:"absolute",left:(x+bx-length)/2,top:(y+by-4)/2,width:length,height:4,borderRadius:2,backgroundColor:"#ffd478",borderWidth:1,borderColor:"#252020",transform:[{rotate:rotation+"deg"}],zIndex:1}}/>)}
  {edgeHandles&&segments.map(({x,y,bx,by},i)=><View key={"mid"+i} pointerEvents="none" style={{position:"absolute",left:(x+bx)/2-5,top:(y+by)/2-5,width:10,height:10,borderRadius:5,backgroundColor:"white",borderColor:"#252020",borderWidth:1,zIndex:2}}/>)}
  {points.map((p,i)=>{const r=selected===i?9:8;return <View key={"point"+i} pointerEvents="none" testID="native-crop-handle"
   style={{position:"absolute",left:p.x*width-r,top:p.y*height-r,width:2*r,height:2*r,borderRadius:r,backgroundColor:selected===i?"#ffd478":"white",borderColor:"#252020",borderWidth:1,zIndex:2}}/>})}
 </>;
}
