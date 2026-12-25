import React,{useState} from "react";
import {View,Pressable} from "react-native";
import {Popup} from "./Popup";
import {Button,Label,useApp} from "./ui";
import {initialReturnDate,returnDateKey,returnDateLabel,returnMonthCells,shiftReturnDate,monthNames} from "./returnDueDate";

// iOS inline native pickers can open at the Unix epoch and fail to navigate.
// Use the same local, deterministic date-only popup for all Book Editor dates.
export function BookDateSelection({value,apply,close,now,title="Return Due Date",idPrefix="return-due"}){
 const {t}=useApp();
 const [draft,setDraft]=useState(()=>initialReturnDate(value,now));
 const cells=returnMonthCells(draft),selected=returnDateKey(draft),today=returnDateKey(initialReturnDate("",now));
 const year=draft.getFullYear(),month=draft.getMonth();
 const change=months=>setDraft(prev=>shiftReturnDate(prev,months));
 const shiftEnabled=months=>shiftReturnDate(draft,months)!==draft;
 const line={flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:4};
 const cell={flex:1,minWidth:0,minHeight:40,alignItems:"center",justifyContent:"center"};
 return <Popup title={title} close={close} actions={<>
  <Button compact tone="soft" accessibilityLabel={"Cancel "+title} onPress={close}>Cancel</Button>
  <Button compact tone="save" accessibilityLabel={"Confirm "+title} onPress={()=>apply(selected)}>Done</Button>
 </>}>
  <View style={line}>
   <Button compact tone="soft" accessibilityLabel="Previous year" disabled={!shiftEnabled(-12)} onPress={()=>change(-12)}>«</Button>
   <Button compact tone="soft" accessibilityLabel="Previous month" disabled={!shiftEnabled(-1)} onPress={()=>change(-1)}>‹</Button>
   <View style={{flex:1,minWidth:0,alignItems:"center"}}>
    <Label bold style={{textAlign:"center"}}>{monthNames[month]} {year}</Label>
   </View>
   <Button compact tone="soft" accessibilityLabel="Next month" disabled={!shiftEnabled(1)} onPress={()=>change(1)}>›</Button>
   <Button compact tone="soft" accessibilityLabel="Next year" disabled={!shiftEnabled(12)} onPress={()=>change(12)}>»</Button>
  </View>
  <View style={{flexDirection:"row"}}>
   {["Su","Mo","Tu","We","Th","Fr","Sa"].map(day=><View key={day} style={{...cell,minHeight:24}}><Label bold style={{fontSize:12}}>{day}</Label></View>)}
  </View>
  {Array.from({length:cells.length/7},(_,week)=><View key={week} style={{flexDirection:"row"}}>
   {cells.slice(week*7,week*7+7).map((date,i)=>{
    if(!date)return <View key={"empty"+i} style={cell}/>;
    const key=returnDateKey(date),active=key===selected,isToday=key===today;
    return <Pressable key={key} testID={idPrefix+"-day-"+key} accessibilityRole="button"
      accessibilityLabel={returnDateLabel(date)+(isToday?", today":"")} accessibilityState={{selected:active}}
      onPress={()=>setDraft(date)} style={{...cell,borderRadius:8,backgroundColor:active?t.green:"transparent",borderWidth:isToday&&!active?1:0,borderColor:t.green}}>
      <Label bold={active||isToday} color={active?"#fff":t.ink}>{date.getDate()}</Label>
    </Pressable>;
   })}
  </View>)}
  <View style={line}>
   <Button compact tone="soft" onPress={()=>setDraft(initialReturnDate("",now))}>Today</Button>
   <Label bold style={{flex:1,textAlign:"right"}}>{returnDateLabel(draft)}</Label>
  </View>
 </Popup>;
}

// Retain the existing due-date entry point for callers and regression fixtures.
export const ReturnDueDateSelection=BookDateSelection;
