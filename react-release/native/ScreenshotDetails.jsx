import React,{useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {Button,Field,Label,Toggle} from "./ui";
import {choosePhoto} from "./choosePhoto";
import {recognizeScreenshot,screenshotOCRAvailable} from "./screenshotOCR";
import {labels,extractScreenshot,combineFields,screenshotPatch} from "./screenshotFields";

export function ScreenshotDetails({book,apply,close,lockedField}){
 const [found,setFound]=useState({}),[selected,select]=useState({}),[busy,wait]=useState(false),[message,report]=useState(""),[paste,setPaste]=useState(""),[count,setCount]=useState(0);
 const alive=useRef(true),working=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 function review(input){
  const next=combineFields(found,extractScreenshot(input));
  // If the screenshot identifies another edition, leave the prior draft untouched.
  screenshotPatch(next,{},book);
  const additions={...selected};
  for(const [key,values] of Object.entries(next)){
   if(key===lockedField||values.length!==1){additions[key]=false;continue;}
   if(!(key in additions))additions[key]=book[key]===undefined||book[key]===null||book[key]===""||String(book[key])===values[0];
  }
  setFound(next);select(additions);
  report(Object.keys(next).length?"":"No labeled book details found. Try a clearer screenshot of the product details, or enter the information manually.");
 }
 async function choose(){
  if(working.current||count>=4)return;
  working.current=true;wait(true);report("");
  try{
   const uri=await choosePhoto();
   if(!uri||!alive.current)return;
   const rows=await recognizeScreenshot(uri);
   if(alive.current){review(rows);setCount(x=>x+1);}
  }catch(e){if(alive.current)report(e?.message==="This screenshot belongs to a different ISBN. Choose screenshots of the same edition."?e.message:"Could not read this screenshot. Try a clearer image or paste the book details below.")}
  finally{working.current=false;if(alive.current)wait(false);}
 }
 function readPaste(){
  try{review(paste);setPaste("");}catch(e){report(e.message);}
 }
 const available=screenshotOCRAvailable();
 const canApply=Object.entries(found).some(([k,v])=>selected[k]&&v.length===1&&k!==lockedField);
 return <View style={{gap:6}}>
  <Label bold>Import Book Details</Label>
  <Label style={{fontSize:12}}>Select up to four screenshots of the same edition. Only selected images are read on this device. Review the factual fields before applying. Invalid ISBNs are never imported.</Label>
  {available?<Button compact tone="soft" disabled={busy||count>=4} onPress={choose}>{busy?"Reading screenshot…":count?"Add Another Screenshot":"Choose Screenshot"}</Button>:<Label style={{fontSize:12}}>Local screenshot recognition is unavailable on this browser or build. Paste copied book details instead.</Label>}
  <Field title="Paste Book Details (Optional)" value={paste} set={setPaste} editable={!busy} multiline compact maxLength={12000}/>
  {!!paste.trim()&&<Button compact disabled={busy} onPress={readPaste}>Extract Details</Button>}
  {!!message&&<Label>{message}</Label>}
  {Object.entries(found).map(([key,values])=><View key={key} style={{gap:2}}>
    <Label bold>{labels[key]}: {values.join(" / ")}</Label>
    {values.length!==1?<Label style={{fontSize:12}}>Conflicting values. Enter this field manually.</Label>:key===lockedField?<Label>Fixed for this checklist.</Label>:<>
     {!!book[key]&&String(book[key])!==values[0]&&<Label style={{fontSize:12}}>Current: {String(book[key])}</Label>}
     <Toggle title={"Use "+labels[key]} on={!!selected[key]} set={v=>select(old=>({...old,[key]:v}))} disabled={busy}/>
    </>}
  </View>)}
  <Button compact tone="save" disabled={busy||!canApply} onPress={()=>{try{apply(screenshotPatch(found,selected,book))}catch(e){report(e.message)}}}>Apply Selected Details</Button>
  <Button compact tone="plain" onPress={close}>Cancel Import</Button>
 </View>;
}
