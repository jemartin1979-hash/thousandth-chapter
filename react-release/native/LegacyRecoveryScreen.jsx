import React,{useState} from "react";
import {View,Platform,Alert} from "react-native";
import {File,Paths} from "expo-file-system";
import {shareAsync} from "expo-sharing";
import {Body,Card,Label,Button,Toggle,useApp,row,fill} from "./ui";
import {equalCanonical} from "./planRules";
import {validISBN,cleanISBN,normISBN,media} from "../port/core";
const norm=s=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
function duplicate(a,b){
 const isbn=x=>validISBN(cleanISBN(x.isbn||""))?normISBN(x.isbn):"";
 const i=isbn(a),j=isbn(b);if(i&&j)return i===j;
 if(a.asin&&b.asin&&norm(a.asin)===norm(b.asin))return true;
 return a.title&&b.title&&a.author&&b.author&&norm(a.title)===norm(b.title)&&norm(a.author)===norm(b.author)&&media(a)===media(b);
}
export function recoveryRows(source,books){
 const candidates=new Map(),conflicts=[];
 for(const b of source.pending||[]){
   const same=books.find(x=>x.id===b.id);
   if(same){if(!equalCanonical(same,b))conflicts.push(b);continue}
   candidates.set(b.id,{book:b,duplicate:books.some(x=>duplicate(x,b))});
 }
 return {rows:[...candidates.values()],conflicts,drafts:Object.keys(source.drafts||{}).length};
}
async function exportRecovery(source){
 const text=JSON.stringify({version:1,recovery:"previous-device-library",records:source},null,2),
       name="ttc-previous-device-recovery.json";
 if(Platform.OS==="web"){
   const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
   const link=document.createElement("a");link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
 }
 const file=new File(Paths.cache,name);
 try{file.create({overwrite:true});file.write(text);await shareAsync(file.uri,{mimeType:"application/json",dialogTitle:"Save Recovery Copy"})}
 finally{if(file.exists)file.delete()}
}
export function LegacyRecoveryScreen(){
 const {repo,data,limited,busy,save,back,t}=useApp();
 const source=repo.legacySource?.();
 const recovery=source?recoveryRows(source,data.books):{rows:[],conflicts:[],drafts:0};
 const [selected,choose]=useState(()=>new Set(recovery.rows.filter(x=>!x.duplicate).map(x=>x.book.id)));
 if(!source)return <Body><Card><Label>There are no previous device records to recover.</Label></Card></Body>;
 const apply=()=>Alert.alert("Recover selected books?", "Only missing book records will be added. Existing cloud copies will not be replaced.",[
  {text:"Cancel",style:"cancel"},
  {text:"Recover",onPress:async()=>{
   if(await save(d=>{
    const current=recoveryRows(source,d.books),add=current.rows.filter(x=>selected.has(x.book.id)).map(x=>({...x.book}));
    if(!add.length)throw Error("Those books are already in your library.");
    d.books=[...d.books,...add];
   }))back(true);
  }}
 ]);
 return <Body><Card gap={5}>
  <Label bold>Previous Device Records</Label>
  <Label>Books saved before the upgrade remain on this device. Review missing records or export a recovery copy.</Label>
  {recovery.rows.map(({book,duplicate:matched})=><View key={book.id} style={{...row,paddingVertical:3,borderBottomWidth:1,borderColor:t.line}}><View style={fill}><Label bold>{book.title||"Untitled"}</Label><Label>{book.author||""}{matched?" · Possible duplicate":""}</Label></View>{!limited&&<Toggle title="Recover" on={selected.has(book.id)} set={on=>choose(old=>{const next=new Set(old);if(on)next.add(book.id);else next.delete(book.id);return next})}/>}</View>)}
  {recovery.conflicts.length>0&&<Label color={t.negative}>{recovery.conflicts.length} existing book IDs have different details. No existing record will be overwritten.</Label>}
  {recovery.drafts>0&&<Label color={t.negative}>{recovery.drafts} previous unsent edits are retained in the recovery copy.</Label>}
  {!limited&&recovery.rows.length>0&&<Button compact tone="save" disabled={busy||!recovery.rows.some(x=>selected.has(x.book.id))} onPress={apply}>Recover Selected Books</Button>}
  <Button compact tone="soft" disabled={busy} onPress={()=>exportRecovery(source).catch(()=>Alert.alert("Unable to export","The original recovery records are still saved on this device."))}>Export Recovery Copy</Button>
  <Button compact tone="soft" onPress={()=>back()}>Close</Button>
 </Card></Body>
}
