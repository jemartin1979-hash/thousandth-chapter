import React, {useEffect, useRef, useState} from "react";
import {AccessibilityInfo, Animated, AppState, PanResponder, ScrollView, View} from "react-native";
import {useShelfOrder,useSavedOffset} from "./useShelfOrder";
import {SHELF_PITCH, SHELF_RESUME_MS, mod, rejoinStep, shelfWrapCount} from "./shelfClock";

const held = s => s.touching || s.dragging;

// Do not programmatically scroll a native iOS ScrollView here. Fabric emits
// momentum-end events for scrollTo(animated:false); ScrollView's built-in
// responder then captures touch-downs while it thinks it is animating.
// Moving a clipped, mounted strip does not generate any scroll events.
export default function ShelfIOS({children, paused, clock,positionKey,getPosition}) {
  const width = React.Children.count(children) * SHELF_PITCH;
  const [viewport, measure] = useState(0);
  const [reduce, setReduce] = useState(null);
  const [reader, setReader] = useState(null);
  const [active, activate] = useState(AppState.currentState === "active");
  const [shift] = useState(() => new Animated.Value(0));
  const offset = useRef(0), origin = useRef(0);
  const state = useRef({touching:false, dragging:false, moving:false, deadline:0});
  const nativeOnly = reduce === true || reader === true;
  const glide = reduce === false && reader === false && viewport > 0 && width > viewport;
  const wrapCount=glide?shelfWrapCount(React.Children.count(children),viewport):0;
  const canPan = !paused && active && viewport > 0 && width > viewport;
  const controls = useRef(null);
  const position = x => {
    offset.current = glide && width ? mod(x,width) : Math.max(0,Math.min(x,Math.max(0,width-viewport)));
    shift.setValue(-offset.current);
  };
  const nativeRef=useRef(null);
  useSavedOffset(positionKey,getPosition,offset,viewport,width,x=>{position(x);nativeRef.current?.scrollTo({x,animated:false})},AppState);
  const ordered=useShelfOrder(children,offset,viewport,glide,x=>{
    origin.current+=x-offset.current;position(x);
  });
  const stop = kind => {
    const s = state.current;
    s[kind] = true;
    s.moving = false;
    s.deadline = Infinity;
  };
  const resume = kind => {
    const s = state.current;
    if (!s[kind]) return;
    s[kind] = false;
    if (!held(s)) {
      s.moving = false;
      s.deadline = Date.now() + SHELF_RESUME_MS;
    }
  };
  controls.current = {canPan,position,stop,resume};
  const [pan] = useState(() => {
    const wantsPan = (_,g) => controls.current.canPan &&
      (g.numberActiveTouches ?? 1) === 1 &&
      Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy)*1.2;
    const finish = () => {
      controls.current.resume("touching");
      controls.current.resume("dragging");
    };
    return PanResponder.create({
      onStartShouldSetPanResponder:()=>false,
      onStartShouldSetPanResponderCapture:()=>false,
      onMoveShouldSetPanResponder:wantsPan,
      onMoveShouldSetPanResponderCapture:wantsPan,
      onPanResponderGrant:(_,g)=>{
        controls.current.stop("dragging");
        origin.current = offset.current + g.dx;
      },
      onPanResponderMove:(_,g)=>controls.current.position(origin.current-g.dx),
      onPanResponderRelease:finish,
      onPanResponderTerminate:finish,
      onPanResponderTerminationRequest:()=>true,
    });
  });
  useEffect(()=>{
    let live=true, reduceEvent=false, readerEvent=false;
    const reduceSub=AccessibilityInfo?.addEventListener?.("reduceMotionChanged",v=>{reduceEvent=true;setReduce(v)});
    const readerSub=AccessibilityInfo?.addEventListener?.("screenReaderChanged",v=>{readerEvent=true;setReader(v)});
    Promise.resolve(AccessibilityInfo?.isReduceMotionEnabled?.() ?? false).then(v=>{
      if(live&&!reduceEvent)setReduce(v);
    }).catch(()=>{if(live&&!reduceEvent)setReduce(true)});
    Promise.resolve(AccessibilityInfo?.isScreenReaderEnabled?.() ?? false).then(v=>{
      if(live&&!readerEvent)setReader(v);
    }).catch(()=>{if(live&&!readerEvent)setReader(true)});
    const subscription=AppState.addEventListener("change",s=>activate(s==="active"));
    activate(AppState.currentState==="active");
    return ()=>{live=false;reduceSub?.remove();readerSub?.remove();subscription?.remove()};
  },[]);
  useEffect(()=>{
    const s=state.current;
    s.touching=s.dragging=s.moving=false;
    s.deadline=0;
    position(offset.current);
    if(paused || !glide || !active) return;
    return clock.add({
      tick(previous,_phase,distance){
        if(held(s)||Date.now()<s.deadline)return;
        let advance=distance;
        if(!s.moving){
          advance=rejoinStep(offset.current,previous,distance);
          if(advance===null)return;
          s.moving=true;
        }
        controls.current.position(offset.current+advance);
      },
      release(){if(!held(s))s.deadline=0;},
    });
  },[clock,paused,glide,active]);
  const onLayout=e=>measure(e.nativeEvent.layout.width);
  // Use normal user-driven native scrolling for Reduce Motion and VoiceOver.
  // No duplicate accessibility elements and no artificial momentum events.
  if(nativeOnly)return <ScrollView ref={nativeRef} onScroll={e=>{offset.current=e.nativeEvent.contentOffset.x}} horizontal scrollEnabled={!paused}
    showsHorizontalScrollIndicator={false} removeClippedSubviews={false}
    onLayout={onLayout}><View style={{flexDirection:"row"}}>{ordered}</View></ScrollView>;
  return <View testID="ios-shelf-viewport" onLayout={onLayout}
    style={{overflow:"hidden",alignSelf:"stretch"}}
    {...pan.panHandlers}
    onTouchStartCapture={()=>{if(!paused)stop("touching")}}
    onTouchEnd={()=>resume("touching")} onTouchCancel={()=>resume("touching")}>
    <Animated.View testID="ios-shelf-strip" collapsable={false}
      style={{width:width+wrapCount*SHELF_PITCH,flexDirection:"row",flexShrink:0,transform:[{translateX:shift}]}}>
      <View style={{width,flexDirection:"row",flexShrink:0}}>{ordered}</View>
      {wrapCount>0&&<View style={{width:wrapCount*SHELF_PITCH,flexDirection:"row",flexShrink:0}}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{ordered.slice(0,wrapCount)}</View>}
    </Animated.View>
  </View>;
}

