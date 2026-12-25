import React,{useState} from "react";
import {View,Pressable,Keyboard} from "react-native";
import {Popup} from "./Popup";
import {Button,Label,useApp} from "./ui";
import {initialReturnDate,returnDateKey,returnDateLabel,returnMonthCells,shiftReturnDate,monthNames,calendarBounds,clampCalendarDate,calendarDateAllowed,calendarMonthAllowed} from "./returnDueDate";

const weekdayNames=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const makeDraft=(value,now,bounds)=>clampCalendarDate(initialReturnDate(value,now),bounds);

// One date-only calendar for Android, iOS, iPad and web. No native pickers,
// date-input keyboard, database work, or intermediate edits to the caller.
export function DateSelection({value,apply,close,now,title="Choose Date",idPrefix="date",minimumDate,maximumDate,active=true,fallback=null}){
 const {t}=useApp();
 const bounds=calendarBounds(minimumDate,maximumDate);
 const [state,setState]=useState(()=>({active,value,draft:makeDraft(value,now,bounds),yearMode:false,monthMode:false}));
 // When used by a parent popup (e.g. a memory), switch its content instead
 // of presenting a second native modal. Reset the local draft on each open.
 let current=state;
 if(state.active!==active||state.value!==value){
  current={active,value,draft:makeDraft(value,now,bounds),yearMode:false,monthMode:false};
  setState(current);
 }
 if(!active)return fallback;
 const draft=clampCalendarDate(current.draft,bounds),selected=returnDateKey(draft);
 const today=returnDateKey(initialReturnDate("",now));
 const year=draft.getFullYear(),month=draft.getMonth(),cells=returnMonthCells(draft);
 const move=months=>clampCalendarDate(shiftReturnDate(draft,months),bounds);
 const change=months=>setState(prev=>({...prev,draft:move(months)}));
 const select=date=>setState(prev=>({...prev,draft:date,yearMode:false,monthMode:false}));
 const toggleYears=()=>setState(prev=>({...prev,yearMode:!prev.yearMode,monthMode:false}));
 const toggleMonths=()=>setState(prev=>({...prev,yearMode:false,monthMode:!prev.monthMode}));
 const firstYear=Math.floor((year-1)/12)*12+1;
 const yearEnabled=y=>y>=1&&y<=9999&&y>=bounds.min.getFullYear()&&y<=bounds.max.getFullYear();
 const row={flexDirection:"row",alignItems:"center",justifyContent:"space-between"};
 const cell={flex:1,minWidth:0,minHeight:40,alignItems:"center",justifyContent:"center"};
 const accent=t.accentInk||t.green||"#67528a",fillColor=t.action||t.green||"#67528a",fillInk=t.actionInk||"#fff";
 const arrow=(label,glyph,enabled,press)=><Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!enabled} accessibilityState={{disabled:!enabled}} onPress={press} style={{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center",opacity:enabled?1:.36}}><Label bold style={{fontSize:25}}>{glyph}</Label></Pressable>;
 const yearHeader=<View style={{backgroundColor:fillColor,paddingHorizontal:17,paddingVertical:11,gap:2}}>
  <Label bold color={fillInk} style={{fontSize:13}}>{title}</Label>
  <Pressable accessibilityRole="button" accessibilityLabel="Choose year" accessibilityState={{expanded:current.yearMode}} onPress={toggleYears} style={{minHeight:30,alignSelf:"flex-start",justifyContent:"center"}}>
   <Label bold color={fillInk} style={{fontSize:18}}>{year} ⌄</Label>
  </Pressable>
  <Label color={fillInk} bold style={{fontSize:28}}>{weekdayNames[draft.getDay()]}, {monthNames[month].slice(0,3)} {draft.getDate()}</Label>
 </View>;
 return <Popup title={title} calendar header={yearHeader} close={close} actionAlignment="flex-end" actions={<>
  <Button compact tone="soft" accessibilityLabel={"Cancel "+title} onPress={close}>Cancel</Button>
  <Button compact tone="save" accessibilityLabel={"Confirm "+title} disabled={!calendarDateAllowed(draft,bounds)} onPress={()=>apply(selected)}>OK</Button>
 </>}>
  {current.yearMode?<View style={{gap:5}}>
   <View style={row}>
    {arrow("Previous years","‹",firstYear>bounds.min.getFullYear(),()=>change(-144))}
    <Label bold style={{textAlign:"center"}}>{firstYear} – {Math.min(9999,firstYear+11)}</Label>
    {arrow("Next years","›",firstYear+11<bounds.max.getFullYear(),()=>change(144))}
   </View>
   {Array.from({length:4},(_,r)=><View key={r} style={row}>
    {Array.from({length:3},(_,i)=>{
     const y=firstYear+r*3+i,enabled=yearEnabled(y),chosen=y===year;
     if(y>9999)return <View key={y} style={cell}/>;
     return <Pressable key={y} testID={idPrefix+"-year-"+y} accessibilityRole="button" accessibilityLabel={String(y)} accessibilityState={{selected:chosen,disabled:!enabled}} disabled={!enabled}
       onPress={()=>setState(prev=>({...prev,draft:clampCalendarDate(shiftReturnDate(draft,(y-year)*12),bounds),yearMode:false,monthMode:true}))}
       style={{...cell,opacity:enabled?1:.35,backgroundColor:chosen?fillColor:"transparent",borderRadius:18}}>
      <Label bold={chosen} color={chosen?fillInk:t.ink}>{y}</Label>
     </Pressable>;
    })}
   </View>)}
  </View>:current.monthMode?<View style={{gap:5}}>
   <View style={row}>
    {arrow("Previous year","‹",year>bounds.min.getFullYear(),()=>change(-12))}
    <Label bold>{year}</Label>
    {arrow("Next year","›",year<bounds.max.getFullYear(),()=>change(12))}
   </View>
   {Array.from({length:4},(_,r)=><View key={r} style={row}>
    {Array.from({length:3},(_,i)=>{
     const m=r*3+i,d=shiftReturnDate(draft,m-month),enabled=calendarMonthAllowed(d,bounds),chosen=m===month;
     return <Pressable key={m} testID={idPrefix+"-month-"+(m+1)} accessibilityRole="button" accessibilityLabel={monthNames[m]}
       accessibilityState={{selected:chosen,disabled:!enabled}} disabled={!enabled}
       onPress={()=>select(clampCalendarDate(d,bounds))}
       style={{...cell,opacity:enabled?1:.35,backgroundColor:chosen?fillColor:"transparent",borderRadius:18}}>
      <Label bold={chosen} color={chosen?fillInk:t.ink}>{monthNames[m].slice(0,3)}</Label>
     </Pressable>;
    })}
   </View>)}
  </View>:<>
   <View style={row}>
    {arrow("Previous month","‹",calendarMonthAllowed(shiftReturnDate(draft,-1),bounds)&&returnDateKey(move(-1))!==selected,()=>change(-1))}
    <Pressable accessibilityRole="button" accessibilityLabel="Choose month" onPress={toggleMonths} style={{flex:1,alignItems:"center",justifyContent:"center",minHeight:44}}><Label bold style={{textAlign:"center"}}>{monthNames[month]} {year}</Label></Pressable>
    {arrow("Next month","›",calendarMonthAllowed(shiftReturnDate(draft,1),bounds)&&returnDateKey(move(1))!==selected,()=>change(1))}
   </View>
   <View style={row}>{["S","M","T","W","T","F","S"].map((day,i)=><View key={i} style={{...cell,minHeight:25}}><Label style={{fontSize:12}}>{day}</Label></View>)}</View>
   {Array.from({length:6},(_,week)=><View key={week} style={row}>
    {Array.from({length:7},(_,i)=>{
     const date=cells[week*7+i];
     if(!date)return <View key={"empty"+i} style={cell}/>;
     const key=returnDateKey(date),chosen=key===selected,isToday=key===today,enabled=calendarDateAllowed(date,bounds);
     return <Pressable key={key} testID={idPrefix+"-day-"+key} accessibilityRole="button" accessibilityLabel={returnDateLabel(date)+(isToday?", today":"")} accessibilityState={{selected:chosen,disabled:!enabled}} disabled={!enabled}
       onPress={()=>select(date)} style={{...cell,opacity:enabled?1:.35}}>
      <View style={{width:"88%",maxWidth:39,aspectRatio:1,borderRadius:40,alignItems:"center",justifyContent:"center",backgroundColor:chosen?fillColor:"transparent",borderWidth:isToday&&!chosen?1:0,borderColor:accent}}>
       <Label bold={chosen||isToday} color={chosen?fillInk:t.ink}>{date.getDate()}</Label>
      </View>
     </Pressable>;
    })}
   </View>)}
  </>}
 </Popup>;
}

// A date box is a button, not an editable text input. Tapping anywhere on
// the box opens the same calendar, including when a hardware keyboard exists.
export function DateField({title,value,onOpen,apply,minimumDate,maximumDate,idPrefix="date-field",clear,placeholder="YYYY-MM-DD",disabled=false}){
 const {t}=useApp();
 const [open,setOpen]=useState(false);
 const activate=()=>{Keyboard?.dismiss?.();if(onOpen)onOpen();else setOpen(true)};
 return <View style={{gap:3}}>
  {!!title&&<Label bold style={{fontSize:13}}>{title}</Label>}
  <Pressable testID={idPrefix+"-field"} accessibilityRole="button" accessibilityLabel={title||"Choose Date"} accessibilityHint="Opens calendar" accessibilityValue={{text:value||placeholder}} accessibilityState={{disabled,expanded:open}} disabled={disabled} onPress={activate}
    style={{borderWidth:1,borderColor:t.border,borderRadius:8,backgroundColor:t.paper,paddingHorizontal:9,paddingVertical:6,minHeight:38,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:7,opacity:disabled?.5:1}}>
   <Label style={{flex:1,opacity:value?1:.65}}>{value||placeholder}</Label>
   <Label color={t.accentInk||t.ink} style={{fontSize:16}}>▦</Label>
  </Pressable>
  {!!value&&clear&&<View style={{alignSelf:"flex-end"}}><Button compact tone="plain" accessibilityLabel={"Clear "+title} onPress={clear}>Clear</Button></View>}
  {open&&!onOpen&&<DateSelection title={title} idPrefix={idPrefix} value={value} minimumDate={minimumDate} maximumDate={maximumDate} apply={v=>{apply(v);setOpen(false)}} close={()=>setOpen(false)}/>}
 </View>;
}
