import React, { useState } from "react";
import { View,Pressable,Keyboard } from "react-native";
import { PopupChoice,Popup } from "./Popup";
import { DateField,DateSelection } from "./DateSelection";
import { Button, Body, Card, Field, Label, wrap, useApp } from "./ui";
import {
  publicationMonths,
  publicationDateParts,
  publicationDateValue,
  publicationDateLabel,
} from "./publication";
export function Publication({ value, cancel, apply, popup=false, active=true, fallback=null }) {
  const { t } = useApp();
  const [part, set] = useState(() => publicationDateParts(value)),
    [monthOpen,setMonthOpen]=useState(false),[calendar,showCalendar]=useState(false),[source,setSource]=useState({active,value});
  // An embedded editor shares its existing Popup, with no stacked native modal.
  if(source.active!==active||source.value!==value){
    setSource({active,value});set(publicationDateParts(value));setMonthOpen(false);showCalendar(false);
  }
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
  const form=(
      <Card compact gap={5} title={popup?undefined:"Publication Date"}>
        <View style={wrap}>
          {options.map(([id, name]) => (
            <Button compact
              key={id}
              small
              tone={id === mode ? "selected" : "plain"} selected={id===mode}
              onPress={() => {
                showCalendar(false);edit({ mode: id });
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
            <DateField title="Full Publication Date" value={date} idPrefix="publication"
              onOpen={()=>showCalendar(true)}/>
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
  );
  const initialDate=date||(/^\d{4}$/.test(year)&&Number(year)>0?year+"-"+(/^(0[1-9]|1[0-2])$/.test(month)?month:"01")+"-01":"");
  const calendarProps={title:"Full Publication Date",idPrefix:"publication",value:initialDate,
    apply:date=>{edit({date});showCalendar(false)},close:()=>showCalendar(false)};
  if(popup)return <DateSelection {...calendarProps} active={active&&calendar}
    fallback={active?<Popup title="Publication Date" close={cancel}>{form}</Popup>:fallback}/>;
  return <Body compact>{form}{calendar&&<DateSelection {...calendarProps}/>}</Body>;
}
