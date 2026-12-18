import React, { useState } from "react";
import { View,Pressable,Keyboard } from "react-native";
import { PopupChoice } from "./Popup";
import { DateSelection } from "./DateSelection";
import { Button, Body, Card, Field, Label, wrap, useApp } from "./ui";
import {
  publicationMonths,
  publicationDateParts,
  publicationDateValue,
  publicationDateLabel,
} from "./publication";
import { today } from "./model";
export function Publication({ value, cancel, apply }) {
  const { t } = useApp();
  const [part, set] = useState(() => publicationDateParts(value)),
    [calendar, show] = useState(false),[monthOpen,setMonthOpen]=useState(false);
  const { year, month, date, mode, custom } = part;
  const edit = (patch) => set((old) => ({ ...old, ...patch }));
  const result = publicationDateValue(mode, year, month, date, custom);
  const options = [
    ["year", "Year Only"],
    ["month", "Month and Year"],
    ["full", "Full Date"],
    ["unknown", "Unknown"],
  ];
  if (publicationDateParts(value).mode === "custom")
    options.push(["custom", "Original / Custom Date"]);
  return (
    <Body compact>
      <Card compact gap={5} title="Publication Date">
        <View style={wrap}>
          {options.map(([id, name]) => (
            <Button compact
              key={id}
              small
              tone={id === mode ? "selected" : "plain"} selected={id===mode}
              onPress={() => {
                show(false);
                edit({ mode: id });
              }}
            >
              {name}
            </Button>
          ))}
        </View>
        {mode === "month" && (
          <>
            <Label bold>Month</Label>
            <Pressable accessibilityRole="button" accessibilityLabel="Publication Month" accessibilityState={{expanded:monthOpen}} onPress={()=>{Keyboard?.dismiss?.();setMonthOpen(true)}} style={{minHeight:42,borderWidth:1,borderColor:t.border,borderRadius:8,padding:8,flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>
              <Label>{publicationMonths[Number(month)-1]||"Select Month"}</Label><Label>⌄</Label>
            </Pressable>
            {monthOpen&&<PopupChoice label="Publication Month" options={[{id:"",name:"Select Month"},...publicationMonths.map((name,i)=>({id:String(i+1).padStart(2,"0"),name}))]} value={month} choose={month=>edit({month})} close={()=>setMonthOpen(false)}/>}

          </>
        )}
        {["year", "month"].includes(mode) && (
          <Field compact
            title="Publication Year"
            value={year}
            maxLength={4}
            keyboardType="number-pad"
            set={(year) => edit({ year })}
          />
        )}
        {mode === "full" && (
          <>
            <Field compact
              title="Full Publication Date"
              placeholder="YYYY-MM-DD"
              value={date}
              set={(date) => edit({ date })}
            />
            <Button compact tone="soft" onPress={() => show(!calendar)}>
              Choose From Calendar
            </Button>
            {calendar && (
              <DateSelection
                mode="date"
                value={result ? new Date(result + "T12:00:00") : new Date()}
                onChange={(event, d) => {
                  show(false);
                  if (d && event?.type !== "dismissed")
                    edit({ date: today(d) });
                }}
              />
            )}
          </>
        )}
        {mode === "custom" && (
          <Field compact
            title="Original Date"
            value={custom}
            set={(custom) => edit({ custom })}
          />
        )}
        <Label>
          {result === null
            ? "Enter a valid publication date."
            : result
              ? publicationDateLabel(result)
              : "No publication date"}
        </Label>
        <View style={wrap}>
          <Button compact
            tone="save"
            disabled={result === null}
            onPress={() => {
              if (result !== null) apply(result);
            }}
          >
            Apply
          </Button>
          <Button compact tone="soft" onPress={cancel}>
            Cancel
          </Button>
        </View>
      </Card>
    </Body>
  );
}
