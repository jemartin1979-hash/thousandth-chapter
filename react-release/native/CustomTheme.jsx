import React, { useState } from "react";
import { View, Pressable, TextInput, Text } from "react-native";
import { names, validColor, palette, channelHex, contrast } from "./palette";
import { themes } from "./rules";
import { row, wrap, fill } from "./ui";

function Channel({ index, value, change }) {
  const [width, measure] = useState(0);
  const n = parseInt(value.slice(index * 2 + 1, index * 2 + 3), 16);
  const label = ["Red", "Green", "Blue"][index];
  const set = (amount) => change(channelHex(value, index, amount));
  const drag = (e) => {
    if (width) set((255 * e.nativeEvent.locationX) / width);
  };
  return (
    <View style={row}>
      <Text style={{ width: 46, color: "#302638" }}>{label}</Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 255, now: n }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) =>
          set(n + (e.nativeEvent.actionName === "increment" ? 1 : -1))
        }
        style={{ ...fill, height: 32, justifyContent: "center" }}
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={drag}
        onResponderMove={drag}
      >
        <View
          pointerEvents="none"
          style={{ height: 10, borderRadius: 5, backgroundColor: "#e5e3ea" }}
        >
          <View
            style={{
              backgroundColor: ["#bc3544", "#367957", "#4666b0"][index],
              height: 10,
              borderRadius: 5,
              width: (100 * n) / 255 + "%",
            }}
          />
          <View
            style={{
              position: "absolute",
              top: -5,
              left: (100 * n) / 255 + "%",
              marginLeft: -10,
              width: 20,
              height: 20,
              borderRadius: 10,
              borderWidth: 2,
              borderColor: "#302638",
              backgroundColor: "white",
            }}
          />
        </View>
      </View>
      <Text style={{ width: 36, color: "#302638", textAlign: "right" }}>
        {n}
      </Text>
    </View>
  );
}
export function CustomTheme({ colors, change }) {
  const current = palette(colors);
  const [index, pick] = useState(0),
    [draft, type] = useState(null);
  const value = current[index];
  const apply = (x) => {
    type(null);
    change(current.map((v, i) => (i === index ? x : v)));
  };
  const low =
    contrast(current[0], current[5]) < 4.5 ||
    [2, 4].some((i) => contrast(current[i], current[3]) < 4.5);
  return (
    <View
      style={{
        gap: 4,
        padding: 7,
        backgroundColor: "white",
        borderRadius: 12,
      }}
    >
      {names.map((label, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          accessibilityState={{ selected: i === index }}
          onPress={() => {
            pick(i);
            type(null);
          }}
          style={{
            ...row,
            padding: 4,
            minHeight: 34,
            borderRadius: 8,
            backgroundColor: i === index ? "#ede9f7" : "white",
          }}
        >
          <View
            style={{
              backgroundColor: current[i],
              width: 26,
              height: 26,
              borderWidth: 1,
              borderColor: "#999",
              borderRadius: 6,
            }}
          />
          <Text
            style={{
              ...fill,
              color: "#302638",
              fontWeight: i === index ? "700" : "400",
            }}
          >
            {label}
          </Text>
          <Text style={{ color: "#302638" }}>{current[i]}</Text>
        </Pressable>
      ))}
      <Text style={{ fontWeight: "700", color: "#302638" }}>
        {names[index]}
      </Text>
      <View style={wrap}>
        {Object.entries(themes).map(([name, values]) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={"Use " + name + " " + names[index]}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              borderWidth: 1,
              borderColor: "#97909c",
              backgroundColor: values[index],
            }}
            onPress={() => apply(values[index])}
          />
        ))}
      </View>
      <TextInput
        accessibilityLabel="Hex Color"
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={7}
        style={{
          color: "#302638",
          borderColor: "#999",
          borderWidth: 1,
          borderRadius: 8,
          minHeight: 44,
          padding: 8,
        }}
        value={draft ?? value}
        onChangeText={(v) => {
          const next = v.startsWith("#") ? v : "#" + v;
          if (validColor(next)) apply(next);
          else type(v);
        }}
        onBlur={() => type(null)}
      />
      {draft != null && (
        <Text style={{ color: "#932438" }}>
          Enter six hex digits to apply the color.
        </Text>
      )}
      {[0, 1, 2].map((i) => (
        <Channel key={i} index={i} value={value} change={apply} />
      ))}
      {low && (
        <Text style={{ color: "#932438" }}>
          Some text may be hard to read. Try a lighter background or darker
          text.
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        style={{ padding: 12, backgroundColor: "#ede9f7", borderRadius: 10 }}
        onPress={() => {
          type(null);
          change([...themes.Classic]);
        }}
      >
        <Text style={{ color: "#302638" }}>Reset Colors To Classic</Text>
      </Pressable>
    </View>
  );
}
