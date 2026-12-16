import React, { useState } from "react";
import { View } from "react-native";
import { listeningPosition, durationText } from "../port/core";
import { listeningText } from "./readingText";
import { Button, Field, Label, row, fill } from "./ui";
const present = (x) => x !== null && x !== undefined && x !== "";
function parts(n) {
  return present(n) ? [String(Math.floor(n / 60)), String(n % 60)] : ["", ""];
}
export function timeEdit(pair, index, value) {
  const next = [...pair];
  next[index] = value;
  if (index === 1 && Number(value) >= 60) next[0] = "";
  const minutes = next.every((x) => x === "")
    ? null
    : Number(next[0]) * 60 + Number(next[1]);
  return { next, minutes };
}
export function Time({ title, value, set, compact=false }) {
  const [editing, edit] = useState(null);
  const pair = editing || parts(value);
  return (
    <View style={{ gap: 4 }}>
      <Label bold style={compact?{fontSize:13}:undefined}>{title}</Label>
      {["Hours", "Minutes"].map((name, index) => {
        const step = index ? 1 : 60;
        const adjust = (delta) => {
          edit(null);
          set(Math.max(0, Math.min(599999, Number(value || 0) + step * delta)));
        };
        return (
          <View key={name} style={row}>
            <Label style={{...fill,...(compact?{fontSize:13}:{})}}>{name}</Label>
            <Button compact={compact}
              accessibilityLabel={"Decrease " + title + " " + name}
              tone="soft"
              onPress={() => adjust(-1)}
            >
              −
            </Button>
            <View style={fill}>
              <Field compact={compact}
                title=""
                accessibilityLabel={title + " " + name}
                keyboardType="number-pad"
                placeholder="0"
                value={pair[index]}
                onBlur={() => edit(null)}
                set={(text) => {
                  if (!/^\d*$/.test(text)) return;
                  const { next, minutes } = timeEdit(pair, index, text);
                  edit(next);
                  set(minutes);
                }}
              />
            </View>
            <Button compact={compact}
              accessibilityLabel={"Increase " + title + " " + name}
              tone="soft"
              onPress={() => adjust(1)}
            >
              +
            </Button>
          </View>
        );
      })}
      {value > 599999 && <Label>Enter a time under 10,000 hours.</Label>}
    </View>
  );
}
export function AudioPosition({ book, patch, compact=false }) {
  const {
    durationMinutes: total,
    listeningMinutes: m,
    listeningPercent: p,
  } = book;
  const pos = listeningPosition(total, m, p);
  const setTime = (minutes, duration = total) =>
    patch({
      durationMinutes: duration,
      listeningMinutes: minutes,
      listeningPercent: listeningPosition(duration, minutes, null).percent,
    });
  return (
    <>
      <Time compact={compact}
        title="Total Duration"
        value={total}
        set={(n) =>
          present(m) ? setTime(m, n) : patch({ durationMinutes: n })
        }
      />
      <Time compact={compact}
        title="Listening Position"
        value={pos.minutes}
        set={(n) => setTime(n)}
      />
      <Field compact={compact}
        title="Listening Progress (%)"
        keyboardType="number-pad"
        value={pos.percent}
        set={(v) => {
          if (/^\d*$/.test(v))
            patch({
              listeningMinutes: null,
              listeningPercent: v === "" ? null : Number(v),
            });
        }}
      />
      {pos.percent > 100 && (
        <Label>Reading progress exceeds the total duration.</Label>
      )}
    </>
  );
}
export function AudioDetails({ book }) {
  const {
    durationMinutes: total,
    listeningMinutes: m,
    listeningPercent: p,
  } = book;
  const progress = listeningText(total, m, p);
  return (
    <>
      {present(total) && (
        <View>
          <Label bold style={{fontSize:13}}>Total Duration</Label>
          <Label style={{fontSize:13}}>{durationText(total)}</Label>
        </View>
      )}
      {!!progress && (
        <View>
          <Label bold style={{fontSize:13}}>Listening Position</Label>
          <Label style={{fontSize:13}}>{progress}</Label>
        </View>
      )}
    </>
  );
}
