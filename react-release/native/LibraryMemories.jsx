import React,{useMemo,useState} from "react";
import {View,Pressable,Alert,Platform,Keyboard} from "react-native";
import {useApp,Card,Label,Button,Choices,Field,row,fill} from "./ui";
import {Popup} from "./Popup";
import {SymbolIcon} from "./Symbols";
import {DateSelection} from "./DateSelection";
import {today} from "./model";
import {applyCopyMemory,copyTimeline,memoryEntries,memoryTypes,memoryDateLabel,memoryLimit,memoryNoteLimit,validMemoryDate} from "./copyMemories";

const makeId=()=>Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
function MemoryEditor({book,entry,close}) {
  const {save,busy,startupPending,t}=useApp();
  const [draft,set]=useState(()=>entry?{id:entry.id,kind:entry.kind,note:entry.note,date:entry.date}:{id:makeId(),kind:"memory",note:"",date:""});
  const [picker,show]=useState(false);
  const patch=v=>set(old=>({...old,...v}));
  const ready=draft.note.trim() && (!draft.date||validMemoryDate(draft.date)&&draft.date<=today());
  const submit=async(remove=false)=>{
    if(busy||startupPending)return;
    Keyboard?.dismiss?.();
    if(await save(d=>applyCopyMemory(d,book,{...draft,remove})))close();
  };
  const dismiss=()=>{if(!busy)close()};
  return <Popup title={entry?"Edit Memory":"Add Memory"} keyboard close={dismiss} actions={<>
    <Button compact tone="save" disabled={!ready||busy||startupPending} onPress={()=>submit()}>Save</Button>
    <Button compact tone="soft" disabled={busy} onPress={dismiss}>Cancel</Button>
    {!!entry&&<Button compact tone="mutedDanger" icon="trash" accessibilityLabel="Delete memory" disabled={busy||startupPending} onPress={()=>Alert.alert("Delete this memory?","This will not change the book's other history.",[{text:"Cancel",style:"cancel"},{text:"Delete",style:"destructive",onPress:()=>submit(true)}])}>Delete</Button>}
  </>}>
    <Label bold style={{fontSize:14}}>{book.title}</Label>
    <Choices compact options={Object.values(memoryTypes)} value={memoryTypes[draft.kind]} set={name=>patch({kind:Object.keys(memoryTypes).find(k=>memoryTypes[k]===name)})}/>
    <Field compact title="What do you remember?" value={draft.note} set={note=>patch({note})} multiline maxLength={memoryNoteLimit} placeholder="A gift, a special day, a memory…"/>
    {Platform.OS==="web"?<Field compact title="Date (optional)" placeholder="YYYY-MM-DD" autoCapitalize="none" value={draft.date} set={date=>patch({date})} maxLength={10}/>:<View style={{...row,flexWrap:"wrap",gap:4}}>
      <Label style={{...fill,fontSize:13}}>Date (optional)</Label>
      <Button compact tone="soft" icon="calendar" onPress={()=>{Keyboard?.dismiss?.();show(v=>!v)}}>{draft.date?memoryDateLabel(draft.date):"Choose date"}</Button>
      {!!draft.date&&<Button compact tone="plain" onPress={()=>{patch({date:""});show(false)}}>Clear</Button>}
    </View>}
    {picker&&<DateSelection maximumDate={new Date()} value={draft.date?new Date(draft.date+"T12:00:00"):new Date()} onChange={(event,date)=>{show(false);if(date&&event?.type!=="dismissed")patch({date:today(date)})}}/>}
    {!!draft.date&&(!validMemoryDate(draft.date)||draft.date>today())&&<Label color={t.negative} style={{fontSize:12}}>Enter a valid date on or before today.</Label>}
    <Label style={{fontSize:12}}>Private to your library.</Label>
  </Popup>;
}
function TimelineRow({event,last,onEdit,expanded}) {
  const {t}=useApp();
  return <View style={{flexDirection:"row",gap:8}}>
    <View accessible={false} style={{width:12,alignItems:"center"}}>
      <View style={{width:8,height:8,borderRadius:4,backgroundColor:event.custom?t.accentFill:t.card,borderWidth:1.5,borderColor:t.accentInk,marginTop:5}}/>
      {!last&&<View style={{flex:1,width:1,backgroundColor:t.line,marginTop:2}}/>}
    </View>
    <View style={{...fill,gap:1,paddingBottom:last?1:8}}>
      <Label bold style={{fontSize:13}}>{event.label}</Label>
      <Label style={{fontSize:12}}>{memoryDateLabel(event.date)}</Label>
      {!!event.note&&<Label numberOfLines={expanded?undefined:2} style={{fontSize:13,marginTop:1}}>{event.note}</Label>}
      {!!onEdit&&expanded&&<View style={{alignSelf:"flex-start",marginTop:2}}><Button compact tone="soft" icon="edit" accessibilityLabel={"Edit "+event.label.toLowerCase()+" memory"} onPress={onEdit}>Edit</Button></View>}
    </View>
  </View>;
}
export function StoryOfThisCopy({book,focusEvent}) {
  const {t,busy,startupPending}=useApp();
  const day=today();
  const timeline=useMemo(()=>copyTimeline(book,day),[book,day]);
  const [expanded,toggle]=useState(false),[editor,edit]=useState(null);
  const entries=memoryEntries(book);
  const preview=timeline.find(event=>event.id===focusEvent)||timeline[0];
  const rows=expanded?timeline:preview?[preview]:[];
  return <Card compact gap={5}>
    <View style={{...row,alignItems:"center",flexWrap:"wrap",gap:6}}>
      <Pressable accessibilityRole="button" accessibilityLabel="The Story of This Copy" accessibilityState={{expanded}} onPress={()=>toggle(v=>!v)} style={{...fill,minHeight:32,justifyContent:"center"}}>
        <Label bold style={{fontSize:16}}>The Story of This Copy {expanded?"⌃":"⌄"}</Label>
      </Pressable>
      <Button compact icon="plus" disabled={busy||startupPending||entries.length>=memoryLimit} accessibilityLabel="Add memory" onPress={()=>edit({})}>Memory</Button>
    </View>
    {!timeline.length?<Label style={{fontSize:13}}>Add a personal memory of this copy.</Label>:<>
      {rows.map((event,i)=><TimelineRow key={event.id} event={event} last={i===rows.length-1} expanded={expanded} onEdit={event.custom&&!busy&&!startupPending?()=>edit({entry:entries.find(m=>m.id===event.memoryId)}):undefined}/>)}
      {!expanded&&timeline.length>1&&<Pressable accessibilityRole="button" accessibilityLabel={"View all "+timeline.length+" events"} onPress={()=>toggle(true)} style={{paddingVertical:4,alignSelf:"flex-start",minHeight:28,justifyContent:"center"}}><Label bold color={t.accentInk} style={{fontSize:13}}>View timeline · {timeline.length} events ›</Label></Pressable>}
    </>}
    {!!editor&&<MemoryEditor book={book} entry={editor.entry} close={()=>edit(null)}/>}
  </Card>;
}
export function HomeMemory({memory,open,dismiss}) {
  const {t}=useApp();
  const {book,event,years,anniversary}=memory;
  const when=anniversary?(years===1?"1 year ago":years+" years ago"):"From your library";
  return <View style={{backgroundColor:t.card,borderRadius:10,padding:8,gap:5}}>
    <View style={row}>
      <Pressable accessibilityRole="button" accessibilityLabel={"Library Memories, "+book.title+", "+event.label+", "+when} onPress={open} style={({pressed})=>({...fill,gap:5,opacity:pressed?.8:1})}>
        <View style={row}><Label bold style={{...fill,fontSize:17}}>Library Memories</Label><Label bold color={t.accentInk} style={{fontSize:12}}>{when} ›</Label></View>
        <View style={{...row,gap:8}}>
          <View accessible={false} style={{width:42,height:48,borderRadius:8,backgroundColor:t.paper,borderColor:t.line,borderWidth:1,alignItems:"center",justifyContent:"center"}}><SymbolIcon name="Library" color={t.accentInk} size={25}/></View>
          <View style={{...fill,gap:2}}>
            <Label bold numberOfLines={2} style={{fontSize:14}}>{book.title}</Label>
            <Label style={{fontSize:13}}>{event.label}{event.date?" · "+memoryDateLabel(event.date):""}</Label>
            {!!event.note&&<Label numberOfLines={2} style={{fontSize:13}}>{event.note}</Label>}
          </View>
        </View>
      </Pressable>
      {!!dismiss&&<Pressable accessibilityRole="button" accessibilityLabel="Dismiss this memory for today" onPress={dismiss}
        hitSlop={4} style={{alignSelf:"flex-start",minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"}}>
        <Label bold style={{fontSize:23}}>×</Label>
      </Pressable>}
    </View>
  </View>;
}
