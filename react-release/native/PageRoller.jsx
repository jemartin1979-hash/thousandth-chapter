import React,{useEffect,useRef,useState} from "react";
import {Animated,Keyboard,PanResponder,Platform,Pressable,Text,TextInput,View} from "react-native";
import {pageNumber,pageLimit,pageDialPosition,pagePercent} from "./pageRollerMath";

const PITCH=44,HEIGHT=PITCH*5,OFFSETS=[-3,-2,-1,0,1,2,3];

// Seven mounted rows, even for an unknown or very large book. Paint only the
// changing local dial while dragging; publish one draft change on release.
// The caller's existing Save/Still Reading action remains the only DB write.
export function PageRoller({value,total,set,theme,editable=true,onInteractionChange}){
 const [preview,show]=useState(null);
 const [shift]=useState(()=>new Animated.Value(-PITCH));
 const host=useRef(null),drag=useRef(null),lock=useRef(false),controls=useRef(null);
 const current=pageNumber(value),limit=pageLimit(total,current);
 const selected=preview===null?current:preview;
 const known=pageNumber(total)>0?pageNumber(total):null;
 const percent=pagePercent(preview===null?value:preview,total);
 const change=n=>{
  if(!editable)return;
  const next=String(n);
  if(next!==String(value??""))set(next);
 };
 const interact=active=>{
  if(lock.current===active)return;
  lock.current=active;onInteractionChange?.(active);
 };
 const position=dy=>{
  const session=drag.current;if(!session)return;
  const p=pageDialPosition(session.start,dy,session.limit,PITCH);
  shift.setValue(-PITCH+p.remainder);
  if(session.selected!==p.page){session.selected=p.page;show(p.page);}
 };
 const stop=commit=>{
  const session=drag.current;drag.current=null;
  shift.setValue(-PITCH);show(null);interact(false);
  if(commit&&session&&session.selected!==session.start)change(session.selected);
 };
 controls.current={editable,current,limit,change,position,stop,interact,
  start:()=>{if(!editable)return;Keyboard?.dismiss?.();interact(true);drag.current={start:current,selected:current,limit};}};
 const [pan]=useState(()=>{
  const vertically=(_,g)=>controls.current.editable&&Math.abs(g.dy)>8&&Math.abs(g.dy)>Math.abs(g.dx)*1.15&&(g.numberActiveTouches??1)===1;
  return PanResponder.create({
   onStartShouldSetPanResponder:()=>false,
   onStartShouldSetPanResponderCapture:()=>false,
   onMoveShouldSetPanResponder:vertically,
   onMoveShouldSetPanResponderCapture:vertically,
   onPanResponderGrant:()=>controls.current.start(),
   onPanResponderMove:(_,g)=>controls.current.position(g.dy),
   onPanResponderRelease:()=>controls.current.stop(true),
   onPanResponderTerminate:()=>controls.current.stop(false),
   onPanResponderTerminationRequest:()=>true,
   onShouldBlockNativeResponder:()=>true,
  });
 });
 // React Native Web's host view is a DOM node. Attach wheel only here, not
 // globally; no native dependency, scroll timer, or per-event cloud action.
 useEffect(()=>{
  const node=host.current;
  if(Platform.OS!=="web"||!node?.addEventListener)return;
  const wheel=e=>{
   const c=controls.current;if(!c.editable||!e.deltaY)return;
   e.preventDefault();
   const amount=Math.max(1,Math.min(12,Math.round(Math.abs(e.deltaY)/(e.deltaMode===1?3:PITCH))));
   const next=Math.max(0,Math.min(c.limit,c.current+Math.sign(e.deltaY)*amount));
   c.current=next;c.change(next);
  };
  node.addEventListener("wheel",wheel,{passive:false});
  return()=>node.removeEventListener("wheel",wheel);
 },[]);
 useEffect(()=>()=>{if(lock.current)controls.current.interact(false)},[]);
 const color=theme.ink,soft=theme.line||theme.border;
 return <View testID="current-page-roller" style={{gap:5}}>
  <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8}}>
   <Text style={{color,fontSize:13,fontWeight:"700"}}>Current Page</Text>
   {known!==null&&<Text style={{color,fontSize:13}}>{known.toLocaleString()} pages</Text>}
  </View>
  <View ref={host} testID="page-wheel-viewport" {...pan.panHandlers}
   onTouchStart={()=>{if(editable)interact(true)}}
   onTouchEnd={()=>{if(!drag.current)interact(false)}}
   onTouchCancel={()=>{if(drag.current)stop(false);else interact(false)}}
   style={{height:HEIGHT,borderRadius:10,borderColor:theme.border,borderWidth:1,backgroundColor:theme.paper,overflow:"hidden",position:"relative",...(Platform.OS==="web"?{touchAction:"none"}:{})}}>
   <Animated.View style={{height:PITCH*OFFSETS.length,transform:[{translateY:shift}],flexShrink:0}}>
    {OFFSETS.map(delta=>{
     const n=selected+delta,valid=n>=0&&n<=limit;
     return <Pressable key={delta} accessibilityRole="button" accessibilityLabel={valid?"Go to page "+n:undefined}
      accessibilityElementsHidden={!valid||delta===0} importantForAccessibility={!valid||delta===0?"no-hide-descendants":"auto"}
      disabled={!editable||!valid||delta===0} onPress={()=>change(n)}
      style={{height:PITCH,justifyContent:"center",alignItems:"center",opacity:Math.abs(delta)>=2?.42:.7}}>
      {valid&&delta!==0&&<Text style={{fontSize:20,color,fontVariant:["tabular-nums"]}}>{n}</Text>}
     </Pressable>;
    })}
   </Animated.View>
   <View pointerEvents="box-none" style={{position:"absolute",top:PITCH*2-1,left:8,right:8,height:PITCH,backgroundColor:theme.card,borderColor:soft,borderTopWidth:1,borderBottomWidth:1,borderRadius:6,alignItems:"center",justifyContent:"center"}}>
    <TextInput accessibilityLabel="Current Page" testID="current-page-wheel-input" editable={editable}
     keyboardType="number-pad" inputMode="numeric" selectTextOnFocus returnKeyType="done"
     value={preview===null?String(value??""):String(preview)}
     placeholder="0" placeholderTextColor={color+"99"} maxLength={16}
     onChangeText={x=>{if(editable&&(/^\d*$/.test(x))&&(x===""||Number.isSafeInteger(Number(x))))set(x)}}
     style={{height:PITCH-2,minWidth:96,width:"60%",paddingVertical:0,color,textAlign:"center",fontSize:24,fontWeight:"700",fontVariant:["tabular-nums"]}}/>
   </View>
  </View>
  <Text style={{color,fontSize:12,textAlign:"center"}}>Swipe the wheel or tap the number to type.</Text>
  {percent!==null&&<View style={{gap:4}}>
   <View style={{flexDirection:"row",justifyContent:"space-between"}}>
    <Text style={{color,fontSize:13}}>{selected.toLocaleString()} of {known.toLocaleString()} pages</Text>
    <Text style={{color,fontSize:13,fontWeight:"700"}}>{percent}%</Text>
   </View>
   <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:percent}} style={{height:7,borderRadius:6,overflow:"hidden",backgroundColor:soft}}>
    <View style={{width:percent+"%",height:7,borderRadius:6,backgroundColor:theme.accentFill||theme.green}}/>
   </View>
   {selected>known&&<Text style={{color,fontSize:12}}>Current page is higher than total pages. Check the total.</Text>}
  </View>}
 </View>;
}
