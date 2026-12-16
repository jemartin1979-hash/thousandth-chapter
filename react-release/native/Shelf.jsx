import React, { useEffect, useRef, useState } from "react";
import { ScrollView, AccessibilityInfo, AppState, View } from "react-native";
import { SHELF_PITCH, SHELF_RESUME_MS, mod, rejoinStep } from "./shelfClock";

export default function Shelf({ children, paused, clock }) {
  const count = React.Children.count(children);
  const width = count * SHELF_PITCH;
  const [viewport, measure] = useState(0);
  const [motion, enable] = useState(false);
  const [active, activate] = useState(AppState.currentState === "active");
  const scroll = useRef(null), offset = useRef(0);
  const state = useRef({deadline:0, held:false, moving:false});
  const glide = motion && viewport > 0 && width > viewport;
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
    return () => { current = false; sub?.remove(); subscription?.remove(); };
  }, []);
  useEffect(() => {
    const s = state.current;
    if (paused || !glide || !active) {
      s.moving = false;
      s.held = false;
      s.deadline = 0;
      return;
    }
    // Retain the book position on remount and wait for the common phase.
    offset.current = mod(offset.current, width);
    s.moving = false;
    s.held = false;
    s.deadline = 0;
    return clock.add({
      tick(previous, phase, distance) {
        if (s.held || Date.now() < s.deadline) return;
        let advance = distance;
        if (!s.moving) {
          advance = rejoinStep(offset.current, previous, distance);
          if (advance === null) return;
          s.moving = true;
        }
        offset.current = mod(offset.current + advance, width);
        scroll.current?.scrollTo({ x: offset.current, animated: false });
      },
      release() {
        if (!s.held) s.deadline = 0;
      },
    });
  }, [clock, paused, active, glide, width]);
  const stop = () => {
    state.current.held = true;
    state.current.moving = false;
    state.current.deadline = Infinity;
  };
  const resume = () => {
    state.current.held = false;
    state.current.moving = false;
    state.current.deadline = Date.now() + SHELF_RESUME_MS;
  };
  return (
    <ScrollView
      scrollEnabled={!paused}
      horizontal
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      ref={scroll}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      onTouchStart={stop}
      onTouchEnd={resume}
      onTouchCancel={resume}
      onScrollBeginDrag={stop}
      onScrollEndDrag={resume}
      onMomentumScrollBegin={stop}
      onMomentumScrollEnd={resume}
      scrollEventThrottle={16}
      onScroll={(e) => {
        if (!glide || !state.current.moving)
          offset.current = Math.max(0, e.nativeEvent.contentOffset.x);
      }}
    >
      <View style={{flexDirection:"row"}}>{children}</View>
      {glide && (
        <View style={{flexDirection:"row"}} accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">{children}</View>
      )}
    </ScrollView>
  );
}
