import {usePageScroll,pageScrollKey} from "./pageScroll";
import React,{useRef,useState,useEffect} from "react";
import {View,ScrollView,Animated,Pressable} from "react-native";
import {useApp,Label,fill} from "./ui";
import {groups} from "./organize";

export function ShelfBody({children}){
 const state=useRef({scroll:0,boxes:new Map(),height:0,total:0}).current;
 const {open,save,t,busy,guard,route,scrollPositions}=useApp();
 const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route));
 const {ref}=pageScroll;
 const [drag,set]=useState(null);
 const shift=useRef(new Animated.Value(0)).current;
 const wave=useRef(new Animated.Value(0)).current;
 function stop(){
   clearTimeout(state.hold);clearInterval(state.timer);
   state.animation?.stop();state.touch=null;
   if(guard.current===state.cancel)guard.current=null;
   set(null);
 }
 useEffect(()=>()=>{clearTimeout(state.hold);clearInterval(state.timer);state.animation?.stop();if(guard.current===state.cancel)guard.current=null},[]);
 function update(){
   const d=state.touch;
   if(!d?.active)return;
   const dy=d.y-d.start+state.scroll-d.initial;
   shift.setValue(dy);
   const point=d.y-state.top+state.scroll;
   let target=d.name;
   for(const [name,box] of state.boxes){
     if(point>=box.y&&point<=box.y+box.height){target=name;break}
   }
   if(target!==d.target){d.target=target;set({name:d.name,target})}
 }
 function begin(e,name){
   if(!name||busy||state.touch)return;
   const d=state.touch={name,target:name,start:e.nativeEvent.pageY,y:e.nativeEvent.pageY,initial:state.scroll};
   ref.current?.measureInWindow?.((x,y,w,h)=>{state.top=y;state.height=h});
   state.hold=setTimeout(()=>{
     if(d!==state.touch||state.top==null)return;
     d.active=true;shift.setValue(0);
     state.cancel=stop;guard.current=stop;
     set({name,target:name});
     state.animation=Animated.loop(Animated.sequence([1,-1].map(toValue=>Animated.timing(wave,{toValue,duration:110,useNativeDriver:true}))));
     state.animation.start();
     state.timer=setInterval(()=>{
       const y=d.y-state.top;
       if(Math.abs(d.y-d.start)<5)return;
       const step=y<50?-10:y>state.height-50?10:0;
       if(!step)return;
       const next=Math.max(0,Math.min(state.total-state.height,state.scroll+step));
       if(state.scroll!==next){state.scroll=next;ref.current?.scrollTo({y:next,animated:false});update()}
     },32);
   },450)
 }
 function move(e){
   const d=state.touch;
   if(!d)return;
   d.y=e.nativeEvent.pageY;
   if(e.nativeEvent.touches?.length>1||(!d.active&&Math.abs(d.y-d.start)>7))return stop();
   update();
 }
 function end(){
   const d=state.touch;
   if(!d)return;
   state.quiet=d.active?Date.now()+350:0;
   stop();
   if(!d.active||d.name===d.target)return;
   save(data=>{
     const names=groups(data,"shelves").map(g=>g.name);
     const from=names.indexOf(d.name),to=names.indexOf(d.target);
     if(from<0||to<0)throw Error("Reopen Bookshelves to refresh the list.");
     names.splice(from,1);names.splice(to,0,d.name);
     data.settings.shelfDisplayOrder=names;
   });
 }
 const register=(name,box)=>{if(box)state.boxes.set(name,box);else state.boxes.delete(name)};
 return <ScrollView {...pageScroll.props} style={fill} scrollEnabled={!drag} keyboardShouldPersistTaps="handled"
 onScroll={e=>{state.scroll=e.nativeEvent.contentOffset.y;pageScroll.props.onScroll(e)}} scrollEventThrottle={16}
 onContentSizeChange={(w,h)=>{state.total=h;pageScroll.props.onContentSizeChange(w,h)}} onTouchMove={move} onTouchEnd={end} onTouchCancel={stop}
 onStartShouldSetResponderCapture={()=>false} onMoveShouldSetResponderCapture={()=>!!state.touch?.active}
 onResponderMove={move} onResponderRelease={end} onResponderTerminate={stop} onResponderTerminationRequest={()=>!state.touch?.active}
 contentContainerStyle={{padding:7,gap:5,paddingBottom:42}}>
 <ShelfContext.Provider value={{drag,shift,wave,begin,register,t,tap:name=>{if(!state.touch?.active&&!(Date.now()<state.quiet))open("Library",{filters:{shelf:name}})}}}>{children}</ShelfContext.Provider>
 </ScrollView>
}
const ShelfContext=React.createContext(null);
export function ShelfItem({name,title,children}){
 const ctx=React.useContext(ShelfContext);
 useEffect(()=>()=>ctx?.register(name,null),[name]);
 if(!ctx||!name)return <View><Label bold style={{fontSize:16}}>{title}</Label>{children}</View>;
 const {drag,shift,wave,t}=ctx,lift=drag?.name===name,over=drag?.target===name&&!lift;
 return <Animated.View onLayout={e=>ctx.register(name,e.nativeEvent.layout)} onTouchStart={e=>ctx.begin(e,name)}
 style={{zIndex:lift?10:0,opacity:lift?0.88:1,transform:lift?[{translateY:shift},{rotate:wave.interpolate({inputRange:[-1,1],outputRange:["-0.6deg","0.6deg"]})}]:[]}}>
 <Pressable onPress={()=>ctx.tap(name)} style={{padding:8,gap:4,backgroundColor:t.card,borderRadius:14,borderWidth:1,borderColor:over?t.green:t.line}}>
 <Label bold style={{fontSize:16}}>{title}</Label>{children}</Pressable>
 {over&&<View pointerEvents="none" style={{position:"absolute",left:0,right:0,top:-5,height:4,backgroundColor:t.green}}/>}
 </Animated.View>
}
