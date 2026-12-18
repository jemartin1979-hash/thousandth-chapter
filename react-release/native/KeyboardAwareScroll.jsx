import React from "react";
import {ScrollView,Keyboard,TextInput,Platform} from "react-native";
// scroll-space input position, clipped visible height (keyboard/action bar)
// and current offset; avoid moving any field already fully visible.
export function focusedFieldOffset(offset,viewport,y,height,margin=12){
 if(![offset,viewport,y,height].every(Number.isFinite)||viewport<=0||height<=0)return null;
 if(height>viewport-2*margin)return Math.max(0,y-margin);
 if(y<offset+margin)return Math.max(0,y-margin);
 if(y+height>offset+viewport-margin)return Math.max(0,y+height-viewport+margin);
 return null;
}
export const KeyboardAwareScroll=React.forwardRef(function KeyboardAwareScroll({onLayout,onScroll,onFocus,onFocusCapture,scrollEventThrottle=32,...props},forwarded){
 const ref=React.useRef(null),layout=React.useRef(0),offset=React.useRef(0),timer=React.useRef(null);
 const top=React.useRef(null),live=React.useRef(true),lastField=React.useRef(null);
 const attach=React.useCallback(node=>{ref.current=node;if(typeof forwarded==="function")forwarded(node);else if(forwarded)forwarded.current=node},[forwarded]);
 const reveal=React.useCallback(()=>{
  if(!live.current||!ref.current)return;
  if(Platform.OS==="web"){
   const element=globalThis.document?.activeElement, scroll=ref.current?.getScrollableNode?.()||ref.current;
   if(element?.matches?.("input,textarea,[contenteditable=true]")&&scroll?.contains?.(element)){
    const r=element.getBoundingClientRect(),v=scroll.getBoundingClientRect(),bottom=Math.min(v.bottom,(globalThis.visualViewport?.height||globalThis.innerHeight||v.bottom)+(globalThis.visualViewport?.offsetTop||0));
    const delta=r.bottom+12>bottom?r.bottom+12-bottom:r.top<v.top+12?r.top-v.top-12:0;
    if(delta)ref.current?.scrollTo?.({y:Math.max(0,offset.current+delta),animated:true});
   }
   return;
  }
  const focused=TextInput.State?.currentlyFocusedInput?.(),scroll=ref.current;
  const content=scroll.getInnerViewRef?.();
  if(!focused?.measureLayout||!content||!layout.current)return;
  // measureLayout is intentionally relative to this ScrollView's content:
  // it fails for a focused input in another modal/page instead of scrolling
  // the background behind that input.
  focused.measureLayout(content,(_x,y,_w,h)=>{
    if(!live.current||ref.current!==scroll||TextInput.State?.currentlyFocusedInput?.()!==focused)return;
    const apply=available=>{
     const next=focusedFieldOffset(offset.current,available,y,h);
     if(next!==null&&Math.abs(next-offset.current)>2)scroll.scrollTo?.({y:next,animated:true});
    };
    const keyboardTop=top.current;
    const native=scroll.getNativeScrollRef?.()||scroll;
    if(Number.isFinite(keyboardTop)&&native.measureInWindow)native.measureInWindow((_a,screenY,_b,height)=>apply(Math.min(layout.current,height,Math.max(0,keyboardTop-screenY))));
    else apply(layout.current);
  },()=>{});
 },[]);
 const schedule=React.useCallback(()=>{clearTimeout(timer.current);timer.current=setTimeout(reveal,90)},[reveal]);
 React.useEffect(()=>{
  live.current=true;
  const show=e=>{top.current=e?.endCoordinates?.screenY??Keyboard?.metrics?.()?.screenY??null;schedule()};
  const hide=()=>{top.current=null;lastField.current=null;clearTimeout(timer.current)};
  const subscriptions=[Keyboard?.addListener?.("keyboardDidShow",show),Keyboard?.addListener?.("keyboardDidHide",hide)];
  if(Platform.OS==="ios")subscriptions.push(Keyboard?.addListener?.("keyboardWillChangeFrame",show));
  // Focus can move to another field while the keyboard stays open. Check only
  // on that transition; never continuously pull the user's manual scrolling.
  const interval=setInterval(()=>{if(Platform.OS==="web"||!(top.current!==null||Keyboard?.isVisible?.()))return;
    const focused=TextInput.State?.currentlyFocusedInput?.();
    if(focused&&focused!==lastField.current){lastField.current=focused;schedule()}
  },200);
  interval.unref?.();
  const visual=Platform.OS==="web"?globalThis.visualViewport:null;
  visual?.addEventListener?.("resize",schedule);
  return()=>{live.current=false;clearInterval(interval);clearTimeout(timer.current);subscriptions.forEach(s=>s?.remove?.());visual?.removeEventListener?.("resize",schedule)};
 },[schedule]);
 return <ScrollView {...props} ref={attach} scrollEventThrottle={scrollEventThrottle}
  onLayout={e=>{layout.current=e.nativeEvent.layout.height;onLayout?.(e);schedule()}}
  onScroll={e=>{offset.current=e.nativeEvent.contentOffset.y;onScroll?.(e)}}
  onFocus={e=>{onFocus?.(e);schedule()}} onFocusCapture={e=>{onFocusCapture?.(e);schedule()}}/>;
});
