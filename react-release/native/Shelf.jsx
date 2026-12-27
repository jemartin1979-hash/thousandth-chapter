import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ScrollView, AccessibilityInfo, AppState, View, Platform } from "react-native";
import { SHELF_PITCH, SHELF_RESUME_MS, mod, rejoinStep, shelfWrapCount } from "./shelfClock";

import ShelfIOS from "./ShelfIOS";
import {useShelfOrder,useSavedOffset} from "./useShelfOrder";

const holding = s => s.touching || s.dragging || s.momentum;

export default function Shelf(props) {
  return Platform.OS === "ios" ? <ShelfIOS {...props}/> : <ShelfNative {...props}/>;
}

function ShelfNative({ children, paused, clock,positionKey,getPosition}) {
  const count = React.Children.count(children);
  const width = count * SHELF_PITCH;
  const [viewport, measure] = useState(0);
  const [motion, enable] = useState(false);
  const [active, activate] = useState(AppState.currentState === "active");
  const scroll = useRef(null), offset = useRef(0);
  const state = useRef({deadline:0, touching:false, dragging:false, momentum:false, moving:false});
  const glide = motion && viewport > 0 && width > viewport;
  const wrapCount=glide?shelfWrapCount(count,viewport):0;
  const dimensions=useRef({width});
  useLayoutEffect(()=>{dimensions.current={width}},[width]);
  const applyPosition=x=>{offset.current=x;scroll.current?.scrollTo({x,animated:false})};
  useSavedOffset(positionKey,getPosition,offset,viewport,width,applyPosition,AppState);
  const ordered=useShelfOrder(children,offset,viewport,glide,applyPosition);
  useEffect(() => {
    let current = true;
    const changed = (value) => {
      current = false;
      enable(!value);
    };
    const sub = AccessibilityInfo?.addEventListener?.("reduceMotionChanged", changed);
    AccessibilityInfo?.isReduceMotionEnabled?.().then((v) => {
      if (current) enable(!v);
    }).catch(() => {});
    const subscription = AppState.addEventListener("change", (s) => activate(s === "active"));
    activate(AppState.currentState === "active");
    return () => { current = false; sub?.remove(); subscription?.remove(); };
  }, []);
  useEffect(() => {
    const s = state.current;
    if (paused || !glide || !active) {
      s.moving = false;
      s.touching = s.dragging = s.momentum = false;
      s.deadline = 0;
      return;
    }
    // Retain the book position on remount and wait for the common phase.
    offset.current = mod(offset.current, width);
    s.moving = false;
    s.touching = s.dragging = s.momentum = false;
    s.deadline = 0;
    return clock.add({
      tick(previous, phase, distance) {
        if (holding(s) || Date.now() < s.deadline) return;
        let advance = distance;
        if (!s.moving) {
          advance = rejoinStep(offset.current, previous, distance);
          if (advance === null) return;
          s.moving = true;
        }
        const span=dimensions.current.width;
        if(span<=0)return;
        offset.current = mod(offset.current + advance, span);
        scroll.current?.scrollTo({ x: offset.current, animated: false });
      },
      release() {
        if (!holding(s)) s.deadline = 0;
      },
    });
  }, [clock, paused, active, glide]);
  const stop = kind => {
    const s = state.current;
    s[kind] = true;
    s.moving = false;
    s.deadline = Infinity;
  };
  const resume = kind => {
    const s = state.current;
    // iOS Fabric dispatches onMomentumScrollEnd after every nonanimated
    // scrollTo, even when there was no user momentum. Ignore those ends or
    // each animation frame would pause the shelf for another 3.5 seconds.
    if (!s[kind]) return;
    s[kind] = false;
    if (!holding(s)) {
      s.moving = false;
      s.deadline = Date.now() + SHELF_RESUME_MS;
    }
  };
  return (
    <ScrollView
      scrollEnabled={!paused}
      horizontal
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      ref={scroll}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      onTouchStart={() => {
        state.current.momentum = false; // user interrupts deceleration
        stop("touching");
      }}
      onTouchEnd={() => resume("touching")}
      onTouchCancel={() => resume("touching")}
      onScrollBeginDrag={() => {
        // Native drag events now own this gesture; touch cancellation must
        // not restart the shelf while the finger is still dragging it.
        state.current.touching = state.current.momentum = false;
        stop("dragging");
      }}
      onScrollEndDrag={() => resume("dragging")}
      onMomentumScrollBegin={() => {
        if (!state.current.moving) stop("momentum");
      }}
      onMomentumScrollEnd={() => resume("momentum")}
      scrollEventThrottle={16}
      onScroll={(e) => {
        if (!glide || !state.current.moving)
          offset.current = Math.max(0, e.nativeEvent.contentOffset.x);
      }}
    >
      <View style={{flexDirection:"row"}}>{ordered}</View>
      {wrapCount>0 && (
        <View style={{flexDirection:"row"}} accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">{ordered.slice(0,wrapCount)}</View>
      )}
    </ScrollView>
  );
}

