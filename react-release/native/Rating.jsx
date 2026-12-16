import React from "react";
import { View, Pressable } from "react-native";
import { contrast } from "./palette";
import Svg, { Path } from "react-native-svg";
import { nextStarRating } from "./catalog";
import { outline, pages } from "../port/core";
import { useApp, row } from "./ui";
function BookFill({ fraction, size, color, paper }) {
  const drawing = full => (
    <Svg width={size} height={size} viewBox="0 0 48 44">
      <Path d={outline} fill={full ? color : "none"} stroke={color} strokeWidth={1.4} />
      <Path d={pages} stroke={full ? paper : color} strokeWidth={1.4} fill="none" />
    </Svg>
  );
  return (
    <View pointerEvents="none" style={{width:size,height:size}}>
      {drawing(fraction === 1)}
      {fraction > 0 && fraction < 1 && (
        <View testID="rating-portion" collapsable={false}
          style={{position:"absolute",left:0,top:0,width:size*fraction,height:size,overflow:"hidden"}}>
          {drawing(true)}
        </View>
      )}
    </View>
  );
}

export function Rating({ value = 0, set, size = 24, directSelect = false }) {
  const { t } = useApp();
  const target = i => directSelect && Math.ceil(value) !== i ? i : nextStarRating(value, i);
  const color = [t.green, t.gold].find(c => contrast(c,t.card) >= 3) || t.ink;
  return (
    <View
      accessible={!set}
      accessibilityRole={set ? undefined : "image"}
      accessibilityLabel={set ? undefined : value + " out of 5"}
      style={{ ...row, gap: 2, justifyContent: set ? "center" : "flex-start" }}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable
          key={i}
          disabled={!set}
          accessible={!!set}
          accessibilityRole={set ? "button" : undefined}
          accessibilityLabel={
            set
              ? "Set rating to " + target(i) + " out of 5"
              : undefined
          }
          accessibilityState={
            set ? { selected: value > i - 1 && value <= i } : undefined
          }
          onPress={() => set(target(i))}
        >
          <BookFill fraction={Math.max(0,Math.min(1,value+1-i))}
            size={size} color={color} paper={t.card} />
        </Pressable>
      ))}
    </View>
  );
}
