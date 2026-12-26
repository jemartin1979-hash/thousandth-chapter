import React,{useState,useEffect,useLayoutEffect,useRef} from "react";
import {View,Pressable,Alert} from "react-native";
import {useApp,Body,Card,Label,Button,row,fill,Cover} from "./ui";
import {Rocker} from "./Preferences";
import {Popup,PopupChoice} from "./Popup";
import {CustomTheme} from "./CustomTheme";
import {palette,DEFAULT_THEME} from "./palette";
import * as R from "./rules";
import {sharedSliderSources} from "./sharing";
import {sharedRowScope} from "./ranking";
const keyOf=x=>x.source+":"+x.kind;
const defaultTiles=()=>R.homeTileSelection({},true);
const defaultRows=()=>R.homeRowSelection({},true).filter(x=>x.kind!=="recommended");
export function reorderHomeLayout(layout,prefix,keys){
 if(!Array.isArray(layout))return layout;
 const ordered=keys.map(k=>prefix+k),left=[...ordered];
 const next=[];
 for(const entry of layout){
  if(entry?.key?.startsWith(prefix)&&entry.key!=="row:own:recommended"&&ordered.includes(entry.key)){
   next.push({...entry,key:left.shift()});
  }else if(!entry?.key?.startsWith(prefix)||entry.key==="row:own:recommended")next.push(entry);
 }
 // Preserve other blocks and existing slot positions, appending new selections.
 for(const key of left)next.push({key,column:0});
 return next;
}
function Line({title,on,set,disabled,extra}){
 const {t}=useApp();
 return <View style={{...row,minHeight:33,gap:6,borderBottomWidth:1,borderColor:t.line}}>
  <Label style={{...fill,fontSize:14,opacity:disabled?.5:1}}>{title}</Label>{extra}
  <Rocker label={title} on={!!on} set={set} disabled={disabled}/>
 </View>
}
function Picker({title,value,press,label}){
 const {t}=useApp();
 return <Pressable accessibilityRole="button" accessibilityLabel={label||title} onPress={press}
  style={{...row,minHeight:35,borderRadius:7,backgroundColor:t.line,paddingHorizontal:9,gap:5}}>
  <Label bold style={{...fill,fontSize:14}}>{title}</Label><Label style={{fontSize:13}}>{value}</Label><Label bold>⌄</Label>
 </Pressable>
}
function Segment({options,value,set}){
 const {t}=useApp();
 return <View style={{...row,gap:2,padding:2,borderRadius:8,backgroundColor:t.line}}>
  {options.map(([k,label])=><Pressable key={k} accessibilityRole="button" accessibilityState={{selected:k===value}}
    onPress={()=>set(k)} style={{flex:1,minHeight:32,justifyContent:"center",alignItems:"center",borderRadius:6,backgroundColor:k===value?t.card:"transparent"}}>
    <Label bold={k===value} style={{textAlign:"center",fontSize:12}}>{label}</Label>
  </Pressable>)}
 </View>
}
function move(a,i,delta){const b=[...a],j=i+delta;if(j<0||j>=b.length)return a;[b[i],b[j]]=[b[j],b[i]];return b}
function Selector({kind,stage,update,apply,close}){
 const {account,data,t}=useApp(),isTiles=kind==="tiles";
 const [sources,setSources]=useState([]),[source,pick]=useState(null),[sourceStage,setSourceStage]=useState([]),[message,info]=useState(""),[loading,wait]=useState(false);
 const request=useRef(null);
 const id=x=>isTiles?x:keyOf(x);
 const names=new Map([["own","My Library"],...sources.map(r=>[r.id,r.libraryName||"Connected Library"])]);
 const label=x=>isTiles?R.homeTileLabels[x]:(x.source==="own"?"":(names.get(x.source)||"Unavailable connected library")+" · ")+R.homeRowLabels[x.kind];
 async function load(fresh=false){
  if(!account?.uid)return;
  request.current?.abort();const ctl=new AbortController();request.current=ctl;
  wait(true);info("");
  try{
   // A cache-backed grant read, not a full connection or book query.
   const rows=await sharedSliderSources(account,data,ctl.signal,{fresh});
   if(!ctl.signal.aborted){setSources(rows);if(!rows.length)info("No connected libraries available.")}
  }catch{if(!ctl.signal.aborted){setSources([]);info("Unable to confirm connected libraries.")}}
  finally{if(!ctl.signal.aborted)wait(false)}
 }
 useEffect(()=>{
  if(!isTiles)load();
  return()=>request.current?.abort();
 },[isTiles,account]);
 const orderTitle=isTiles?"Display Order":"Applied Sliders";
 function order(){
  return <>
   <View style={{...row,marginTop:4}}><Label bold style={fill}>{orderTitle}</Label><Button small tone="soft" onPress={()=>update(isTiles?defaultTiles():defaultRows())}>Restore Defaults</Button></View>
   {!stage.length&&<Label style={{fontSize:13}}>No {isTiles?"tiles":"sliders"} selected.</Label>}
   {stage.map((x,i)=><View key={id(x)} testID={isTiles?undefined:"applied-slider-"+id(x)} style={{...row,minHeight:34,gap:5,borderBottomWidth:1,borderColor:t.line}}>
    <Label style={{...fill,fontSize:13}} numberOfLines={2}>{label(x)}</Label>
    {!isTiles&&x.source!=="own"&&!names.has(x.source)&&!loading&&<Button small tone="soft" accessibilityLabel={"Remove "+label(x)} onPress={()=>update(stage.filter(y=>id(y)!==id(x)))}>Remove</Button>}
    <Button small tone="soft" accessibilityLabel={"Move "+label(x)+" up"} disabled={!i} onPress={()=>update(move(stage,i,-1))}>↑</Button>
    <Button small tone="soft" accessibilityLabel={"Move "+label(x)+" down"} disabled={i===stage.length-1} onPress={()=>update(move(stage,i,1))}>↓</Button>
   </View>)}
  </>
 }
 if(isTiles)return <Popup title="Home Page Tiles" close={close} actions={<><Button small tone="save" onPress={apply}>Apply</Button><Button small tone="soft" onPress={close}>Cancel</Button></>}>
  {Object.keys(R.homeTileLabels).map(x=><Line key={x} title={label(x)} on={stage.includes(x)} set={on=>update(on?[...stage,x]:stage.filter(y=>y!==x))}/>)}
  {order()}
 </Popup>;
 const selectedSource=sources.find(x=>x.id===source);
 const choices=source==="own"?Object.keys(R.homeRowLabels).filter(k=>k!=="recommended"):
  Object.keys(R.homeRowLabels).filter(k=>k!=="recommended"&&sharedRowScope(k)&&selectedSource?.collections?.includes(sharedRowScope(k)));
 const cancelSource=()=>{pick(null);setSourceStage([])};
 const beginSource=s=>{setSourceStage(stage.slice());pick(s)};
 // Keep a single native popup mounted. Navigating into a library replaces the
 // content rather than stacking two native modals (particularly on iOS).
 const choosing=source!==null;
 return <Popup title={choosing?names.get(source)||"Connected Library":"Home Page Book Sliders"} close={choosing?cancelSource:close} actions={choosing?
  <><Button small tone="save" onPress={()=>{update(sourceStage);cancelSource()}}>Done</Button><Button small tone="soft" onPress={cancelSource}>Cancel</Button></>:
  <><Button small tone="save" onPress={apply}>Apply</Button><Button small tone="soft" onPress={close}>Cancel</Button></>}>
  {choosing?<>
   {!choices.length&&<Label>No sliders available for this library.</Label>}
   {choices.map(k=>{const x={source,kind:k};return <Line key={k} title={R.homeRowLabels[k]} on={sourceStage.some(y=>id(y)===id(x))} set={on=>setSourceStage(old=>on?[...old.filter(y=>id(y)!==id(x)),x]:old.filter(y=>id(y)!==id(x)))}/>})}
  </>:<>
   <View style={{...row,gap:5}}><Label bold style={fill}>Libraries</Label>{!!account?.uid&&<Button small tone="soft" accessibilityLabel="Refresh connected libraries" disabled={loading} onPress={()=>load(true)}>{loading?"Checking…":"Refresh"}</Button>}</View>
   {[["own","My Library"],...sources.map(r=>[r.id,r.libraryName||"Connected Library"])].map(([s,name])=><Pressable key={s} testID={"slider-source-"+s} accessibilityRole="button" accessibilityLabel={"Choose sliders for "+name} onPress={()=>beginSource(s)} style={{...row,gap:7,minHeight:40,borderRadius:7,paddingHorizontal:9,backgroundColor:t.line}}>
    <Label bold style={{...fill,fontSize:14}} numberOfLines={2}>{name}</Label><Label style={{fontSize:12}}>{stage.filter(x=>x.source===s).length} selected</Label><Label bold>›</Label>
   </Pressable>)}
   {!!message&&<Label style={{fontSize:12}}>{message}</Label>}
   {order()}
  </>}
 </Popup>
}
export function AppearanceLayout(){
 const {data,t,guard,busy,saveSettings,previewProfile,repo}=useApp(),s=data.settings;
 const [draft,set]=useState(s),[dialog,show]=useState(""),[stage,stageSet]=useState([]);
 useEffect(()=>set(s),[s]);
 const patch=x=>set(old=>({...old,...x}));
 useLayoutEffect(()=>{previewProfile?.({theme:draft.theme,customTheme:draft.customTheme});return()=>previewProfile?.(null)},[previewProfile,draft.theme,draft.customTheme]);
 const dirty=JSON.stringify(draft)!==JSON.stringify(s);guard.current=dirty?"dirty":null;
 const tiles=R.homeTileSelection(draft,true),sliders=R.homeRowSelection(draft,true).filter(x=>x.kind!=="recommended");
 const select=kind=>{stageSet(kind==="tiles"?tiles:sliders);show(kind)};
 const close=()=>show("");
 const apply=()=>{const isTiles=dialog==="tiles";patch(isTiles?{homeTiles:stage,homeLayout:reorderHomeLayout(draft.homeLayout,"tile:",stage)}:{homeRows:stage,homeLayout:reorderHomeLayout(draft.homeLayout,"row:",stage.map(keyOf))});close()};
 const save=()=>saveSettings(d=>{for(const k of Object.keys(draft))if(JSON.stringify(draft[k])!==JSON.stringify(s[k]))d.settings[k]=draft[k]});
 const mode=draft.bookSliderDisplay||"title",preview=data.books.filter(b=>b.title).slice(0,3);
 const title=draft.theme||DEFAULT_THEME;
 return <>
 <Body actions={<Button tone="save" disabled={busy||!dirty||!!dialog} onPress={save}>Save</Button>}>
 <Card gap={5}>
  <Label bold>Appearance & Themes</Label>
  <Label style={{fontSize:12}}>Appearance and Home layout sync with your account when you save.</Label>
  {!!repo?.hasLegacyAppearance&&s.appearanceSyncVersion!==1&&<>
   <Label style={{fontSize:12}}>Your existing device layout is preserved. Save a change to sync it across devices, or choose which layout to keep.</Label>
   <View style={row}>
    <Button compact tone="soft" disabled={busy||dirty||!!dialog} onPress={()=>Alert.alert("Sync This Device's Appearance?","This will use this device’s current theme and Home layout on your other devices.",[{text:"Cancel",style:"cancel"},{text:"Sync",onPress:()=>saveSettings(d=>repo.chooseSharedAppearance(d,false))}])}>Sync This Device</Button>
    <Button compact tone="soft" disabled={busy||dirty||!!dialog} onPress={()=>Alert.alert("Use Account Appearance?","Use your previously saved account theme and layout instead of this device’s layout.",[{text:"Cancel",style:"cancel"},{text:"Use Account",onPress:()=>saveSettings(d=>repo.chooseSharedAppearance(d,true))}])}>Use Account Layout</Button>
   </View>
  </>}
  <Picker title="Theme" value={title==="Classic"?"Classic Library":title} press={()=>show("theme")}/>
  {title==="Custom"&&<CustomTheme colors={draft.customTheme} change={customTheme=>patch({customTheme})}/>}
  <Label bold style={{fontSize:14}}>Ranked Bar Charts</Label>
  <Segment options={[["top","Top Result"],["total","Total Collection"]]} value={draft.rankScale||"top"} set={rankScale=>patch({rankScale})}/>
  <Label style={{fontSize:12}}>Scale: {draft.rankScale==="total"?"Entire report or collection":"Largest result"}. Percentages and counts remain the same.</Label>
  <Line title="Stretch Covers To Fill Placeholders" on={draft.stretchCoverPhotos} set={stretchCoverPhotos=>patch({stretchCoverPhotos})}/>
 </Card>
 <Card gap={4}>
  <Label bold>Customize Home</Label>
  <Line title="Track Reading Log" on={draft.trackReadingLog!==false} set={trackReadingLog=>patch({trackReadingLog})}/>
  <Line title="Reading Streak" disabled={draft.trackReadingLog===false} on={draft.trackReadingLog!==false&&!!(draft.showReadingStreak??draft.homeTiles?.includes("streak"))} set={showReadingStreak=>patch({showReadingStreak})}/>
  <Line title="Library Memories" on={draft.showLibraryMemories!==false} set={showLibraryMemories=>patch({showLibraryMemories})}/>
  <Line title="Physical Library Goal" on={draft.physicalGoalEnabled!==false} set={physicalGoalEnabled=>patch({physicalGoalEnabled})}/>
  <Line title="Annual Reading Challenge" on={draft.readingChallengeEnabled!==false} set={readingChallengeEnabled=>patch({readingChallengeEnabled})}/>
  </Card>
 <Card gap={4}>
  <Label bold>Home Page Monthly Charts</Label>
  <Line title="Current Calendar Year" on={draft.homeAnnualChart===true} set={homeAnnualChart=>patch({homeAnnualChart})}/>
  <Line title="Rolling 12 Months" on={draft.homeRollingChart===true} set={homeRollingChart=>patch({homeRollingChart})}/>
 </Card>
 <Card gap={5}>
  <Line title="Home Page Tiles" on={draft.showHomeTiles!==false} set={showHomeTiles=>patch({showHomeTiles})} extra={<Button small tone="soft" accessibilityLabel="Customize Home Page Tiles" onPress={()=>select("tiles")}>{tiles.length} Selected</Button>}/>
  <Line title="Home Page Book Sliders" on={draft.showHomeSliders!==false} set={showHomeSliders=>patch({showHomeSliders})} extra={<Button small tone="soft" accessibilityLabel="Customize Home Page Book Sliders" onPress={()=>select("sliders")}>{sliders.length} Selected</Button>}/>
  <Line title="Recommended for You" on={!draft.hideRecommendations} set={v=>patch({hideRecommendations:!v})}/>
  {!draft.hideRecommendations&&<Line title="Recommend Before 20 Finished Books" on={draft.earlyRecommendations===true} set={earlyRecommendations=>patch({earlyRecommendations})}/>}
  <Label bold style={{fontSize:14}}>Slider Display</Label>
  <Segment value={mode} options={[["cover","Cover Only"],["author","Cover & Author"],["title","Cover & Title"]]} set={bookSliderDisplay=>patch({bookSliderDisplay})}/>
  {preview.length>0&&<View style={{...row,alignItems:"flex-start",justifyContent:"center",gap:7,paddingTop:3}}>{preview.map((b,i)=><View key={b.id||i} style={{width:76,alignItems:"center",gap:3}}><Cover book={b} width={66} sliderHeaderHeight={22}/>{mode!=="cover"&&<Label numberOfLines={2} style={{fontSize:11,textAlign:"center"}}>{mode==="author"?b.author:b.title}</Label>}</View>)}</View>}
 </Card>
 </Body>
 {dialog==="theme"&&<PopupChoice label="Theme" value={title} options={[...Object.keys(R.themes),"Custom"].map(id=>({id,name:id==="Classic"?"Classic Library":id}))} choose={theme=>patch(theme==="Custom"?{theme,customTheme:[...palette(draft.customTheme)]}:{theme})} close={close}/>}
 {(dialog==="tiles"||dialog==="sliders")&&<Selector kind={dialog} stage={stage} update={stageSet} apply={apply} close={close}/>}
 </>
}

