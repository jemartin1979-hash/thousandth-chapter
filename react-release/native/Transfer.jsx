import {userError} from "../port/userError";
import {discardCache} from "./cacheFiles";
import {readBackup,backupText} from "./backup";
import React,{useState,useRef,useEffect} from "react";
import {View,Alert,Pressable} from "react-native";
import {File,Paths} from "expo-file-system";
import {getDocumentAsync} from "expo-document-picker";
import {shareAsync} from "expo-sharing";
import {Label,Field,Button,Card,Body,useApp,row,fill} from "./ui";
import {Rocker} from "./Preferences";
import {Popup} from "./Popup";
import {Glyph} from "../port/camera/Controls";
import {recoverArt,applyArt} from "./catalogArt";
import {validISBN,cleanISBN} from "../port/core";
import {libraryCsv,parseGoodreadsCSV,grPlan,importSources,parseImportTable,externalImportPlan} from "./transfers";

async function choose(type){
  const result=await getDocumentAsync({type:type==="json"?["application/json","text/plain","application/octet-stream"]:["text/csv","text/tab-separated-values","text/plain","application/octet-stream"],copyToCacheDirectory:true,multiple:false});
  if(result.canceled)return null;
  const file=new File(result.assets[0].uri);
  try{
    if(file.size>30*1024*1024)throw Error("Choose a file under 30 MB.");
    return await file.text();
  }finally{discardCache(file.uri);}
}
export function applyBackup(d,result){
  const settings={...result.settings};
  for(const key of ["userProfile","onboardingComplete","recommendationLanguage"]){
    delete settings[key];if(Object.hasOwn(d.settings,key))settings[key]=d.settings[key];
  }
  d.books=result.books;d.settings=settings;
  delete d.metadataReview;delete d.duplicateReviews;
  if(result.years){d.years=result.years;delete d.yearReminder;}
}
export function readDemo(raw){
  const value=JSON.parse(raw);
  if(value?.version!==1||value.demo!==true||!Array.isArray(value.books)||value.books.length>2000||
    !value.books.every(b=>b?.demo===true&&/^demo-[a-z0-9-]+$/i.test(b.id)&&typeof b.title==="string")||
    new Set(value.books.map(b=>b.id)).size!==value.books.length)throw Error("Choose a valid sample library file.");
  return readBackup(JSON.stringify({version:1,books:value.books})).books;
}
export function updateSamples(d,incoming=[],remove=false){
  if(remove){d.books=d.books.filter(b=>b.demo!==true);return;}
  const existing=new Set(d.books.map(b=>b.id));
  d.books=[...d.books,...incoming.filter(b=>!existing.has(b.id))];
}
export function clearBooks(d){d.books=[];delete d.metadataReview;delete d.duplicateReviews;}

const initial={source:"",scope:"all",ratings:true,reviews:true,history:true,covers:false,merge:"skip",owned:false,shelf:"i-own-it"};
const statsLabels={added:"New Books",merged:"To Merge",skipped:"Skipped",conflicts:"Ambiguous",invalid:"Invalid",unknown:"Unknown Format"};
function CompactSelect({title,value,options,open,toggle,pick,disabled}){
  const {t}=useApp();
  return <View style={{gap:3}}>
    <Label bold style={{fontSize:12}}>{title}</Label>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded:open}} disabled={disabled} onPress={toggle} style={{...row,minHeight:32,paddingHorizontal:8,borderRadius:7,backgroundColor:t.line,borderWidth:1,borderColor:t.border}}>
      <Label bold style={{...fill,fontSize:13}}>{options.find(x=>x[0]===value)?.[1]||"Select an App…"}</Label><Label bold style={{fontSize:19}}>{open?"⌃":"⌄"}</Label>
    </Pressable>
    {open&&<View style={{padding:3,borderColor:t.line,borderWidth:1,borderRadius:7}}>
      {options.map(([id,label])=><Pressable key={id} accessibilityRole="button" accessibilityState={{selected:id===value}} onPress={()=>pick(id)} style={{...row,minHeight:32,paddingHorizontal:7,borderRadius:5,backgroundColor:id===value?t.line:"transparent"}}><Label style={{...fill,fontSize:13}} bold={id===value}>{label}</Label>{id===value&&<Label>✓</Label>}</Pressable>)}
    </View>}
  </View>;
}
export function Transfer(){
  const {data,save,saveSettings,busy,guard,t}=useApp();
  const [plan,preview]=useState(null),[working,set]=useState(false),[message,status]=useState(""),
    [options,change]=useState(initial),[menu,showMenu]=useState(""),[reset,resetStep]=useState(0),[phrase,type]=useState("");
  const locked=working||busy;
  const gr=options.source==="goodreads", sampleCount=data.books.filter(b=>b.demo===true).length;
  const running=useRef(false),active=useRef(null),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort()}},[]);
  guard.current=plan||working?"dirty":null;
  const update=o=>{preview(null);showMenu("");change(old=>({...old,...o}));status("")};
  async function run(f){
    if(running.current||busy)return;
    running.current=true;set(true);status("");
    try{await f()}catch(e){if(alive.current)Alert.alert("Backup & Data",userError(e))}
    finally{running.current=false;if(alive.current)set(false);}
  }
  const after=()=>{preview(null);showMenu("");};
  const recover=()=>Alert.alert("Restore Previous Library?","This restores books, settings and reading history from before your last transfer. Current data becomes the next recovery copy. Cloud records are unchanged.",[
    {text:"Cancel",style:"cancel"},{text:"Restore Local Copy",onPress:()=>run(async()=>{if(await save(()=>{},undefined,"recover")){after();status("Library restored.");}})}
  ]);
  async function send(csv){
    const file=new File(Paths.cache,"ttc-library-"+Date.now()+(csv?".csv":".json"));
    try{file.create();file.write(csv?libraryCsv(data.books):backupText(data));await shareAsync(file.uri,{mimeType:csv?"text/csv":"application/json",dialogTitle:csv?"Save Or Share CSV":"Save Or Share Backup"});}
    finally{if(file.exists)file.delete();}
  }
  async function restoreFile(){
    const raw=await choose("json");if(raw===null||!alive.current)return;
    const result=readBackup(raw),revision=data.revision;
    Alert.alert("Restore Backup?",result.books.length+" books · "+(result.years?Object.keys(result.years).length+" saved years. ":"Existing saved years are retained. ")+"This replaces the library on this device. A recovery copy is kept; cloud records are unchanged.",[
      {text:"Cancel",style:"cancel"},{text:"Restore Backup",onPress:()=>run(async()=>{if(data.revision!==revision)throw Error("Library changed. Choose the backup again.");if(await save(d=>applyBackup(d,result),undefined,"replace")){after();status("Backup restored.");}})}
    ]);
  }
  async function prepare(){
    preview(null);const raw=await choose("table");if(raw===null||!alive.current)return;
    const p=gr?grPlan(parseGoodreadsCSV(raw),data.books,options):externalImportPlan(parseImportTable(raw,options.source==="librarything"?"\t":","),data.books,options);
    preview({...p,revision:data.revision,lookup:gr&&options.covers});
  }
  async function apply(){
    if(!plan||plan.revision!==data.revision)throw Error("Library changed. Preview again.");
    let changes=plan.changes;
    if(plan.lookup){
      const controller=new AbortController();active.current=controller;
      try{
        changes=[];
        for(let i=0;i<plan.changes.length;i++){
          if(controller.signal.aborted||!alive.current)return;
          const c=plan.changes[i];let next=c.next;
          if(!next.cover&&validISBN(cleanISBN(next.isbn||""))){
            status("Looking Up Covers · "+(i+1)+" / "+plan.changes.length);
            const art=await recoverArt(next,controller.signal).catch(()=>null);
            if(controller.signal.aborted||!alive.current)return;
            if(art)next=applyArt(next,next,art);
          }
          changes.push({...c,next});
        }
      }finally{if(active.current===controller)active.current=null;}
    }
    if(!alive.current)return;
    if(await save(d=>{const all=new Map(d.books.map(b=>[b.id,b]));for(const c of changes)all.set(c.id,c.next);d.books=[...all.values()];},undefined,"import")){
      after();status("Import Complete · "+changes.length+" Books");
    }
  }
  async function addSamples(){
    const raw=await choose("json");if(raw===null||!alive.current)return;
    const incoming=readDemo(raw);
    Alert.alert("Import Sample Books?",incoming.length+" fictional records. Existing books will be preserved.",[
      {text:"Cancel",style:"cancel"},{text:"Import Sample Books",onPress:()=>run(async()=>{if(await save(d=>updateSamples(d,incoming),undefined,"import"))status("Sample books imported.");})}
    ]);
  }
  const removeSamples=()=>Alert.alert("Remove Sample Books?",sampleCount+" sample books will be removed. Your real books will remain.",[
    {text:"Cancel",style:"cancel"},{text:"Remove Sample Books",style:"destructive",onPress:()=>run(async()=>{if(await save(d=>updateSamples(d,[],true),undefined,"replace")){after();status("Sample books removed.");}})}
  ]);
  const rocker=(title,key,value=options[key],setValue=v=>update({[key]:v}))=><View key={key} style={{...row,minHeight:30,borderTopWidth:1,borderColor:t.line}}><Label style={{...fill,fontSize:13}}>{title}</Label><Rocker label={title} on={value} disabled={locked} set={setValue}/></View>;
  const select=(title,key,values)=><CompactSelect title={title} value={options[key]} options={values} open={menu===key} toggle={()=>showMenu(menu===key?"":key)} pick={v=>update(key==="source"?{source:v,scope:"all"}:{[key]:v})} disabled={locked}/>;
  return <Body actions={plan?<View style={{...row,...fill,justifyContent:"center"}}>
    <Button compact tone="soft" disabled={locked} onPress={()=>{preview(null);status("")}}>Cancel Preview</Button>
    <Button compact tone="save" disabled={locked||!plan.changes.length} onPress={()=>Alert.alert("Confirm Import",plan.changes.length+" new or updated records. Existing records are preserved.",[{text:"Cancel",style:"cancel"},{text:"Import",onPress:()=>run(apply)}])}>Confirm Import</Button>
  </View>:null}>
    <Card gap={5}>
      <Label bold style={{fontSize:16}}>Back Up Your Library</Label>
      <View style={row}><View style={fill}><Button compact tone="soft" disabled={locked} onPress={()=>run(()=>send(false))}>Export Full Backup</Button></View><View testID="transfer-export-csv-cell" style={fill}><Button compact tone="soft" disabled={locked} onPress={()=>run(()=>send(true))}>Export CSV</Button></View></View>
      <View style={{...row,borderTopWidth:1,borderColor:t.line,paddingTop:4}}>
        <View style={{...fill,gap:1}}><Label bold style={{fontSize:13}}>Restore from Backup</Label><Label style={{fontSize:11}}>Choose a TTC JSON file.</Label></View>
        <View testID="transfer-restore-cell" style={fill}><Button compact tone="soft" disabled={locked} onPress={()=>run(restoreFile)}>Restore Backup</Button></View>
      </View>
      {data.transferRecovery&&<View style={{...row,borderTopWidth:1,borderColor:t.line,paddingTop:4}}>
        <View style={{...fill,gap:1}}><Label bold style={{fontSize:13}}>Previous Library</Label><Label style={{fontSize:11}}>{data.transferRecovery.books} books · {new Date(data.transferRecovery.at).toLocaleDateString()}</Label></View>
        <View style={fill}><Button compact tone="soft" disabled={locked} onPress={recover}>Restore Previous Library</Button></View>
      </View>}
    </Card>
    <Card gap={5}>
      <Label bold style={{fontSize:16}}>Import</Label>
      {select("Source App","source",Object.entries(importSources).map(([id,x])=>[id,x.name]))}
      {!!options.source&&<>
        <Label style={{fontSize:12,lineHeight:16}}>{importSources[options.source].help}</Label>
        {select("Books to Import","scope",gr?[["all","Entire Goodreads Library"],["owned","Owned Books Only"],["read","Completed Books"],["tbr","To Be Read"]]:[["all","All Records"],["read","Completed Books"],["tbr","To Be Read"]])}
        {gr?<><Field title="Goodreads Shelf That Means Owned" value={options.shelf} set={shelf=>update({shelf})} editable={!locked} style={{minHeight:35,color:t.ink,borderColor:t.border,borderWidth:1,borderRadius:7,paddingHorizontal:8,paddingVertical:4,fontSize:13}}/>
          <Label style={{fontSize:11}}>Positive Owned Copies also count. Unknown formats require ownership review.</Label>
          {select("Existing Books","merge",[["missing","Fill Missing Fields Only"],["skip","Skip Existing Books"]])}
        </>:rocker("Mark Known Formats as Owned","owned")}
        {rocker("Import Ratings","ratings")}{rocker("Import Reviews and Notes","reviews")}{rocker("Import Reading History","history")}
        {gr&&rocker("Look Up Missing Covers","covers")}
        <Label style={{fontSize:11}}>Existing books are preserved. Export a backup before importing.</Label>
        <Button compact tone="soft" disabled={locked} onPress={()=>run(prepare)}>Choose File & Preview</Button>
        {plan&&<View style={{gap:4,borderTopWidth:1,borderColor:t.line,paddingTop:5}}>
          <Label bold style={{fontSize:14}}>Import Preview</Label>
          {Object.entries(plan.stats).map(([key,v])=><View key={key} style={{...row,minHeight:21}}><Label style={{...fill,fontSize:12}}>{statsLabels[key]||key}</Label><Label bold style={{fontSize:12}}>{v}</Label></View>)}
        </View>}
      </>}
    </Card>
    <Card gap={5}>
      <Label bold style={{fontSize:16}}>Sample Books & Protected Reset</Label>
      <View style={row}><View style={fill}><Button compact tone="soft" disabled={locked} onPress={()=>run(addSamples)}>Import Sample Books</Button></View><View style={fill}><Button compact tone="soft" disabled={locked||!sampleCount} onPress={removeSamples}>Remove Sample Books ({sampleCount})</Button></View></View>
      <View style={{...row,borderTopWidth:1,borderColor:t.line,paddingTop:4}}>
        <Label style={{...fill,fontSize:12}}>Delete books and their reading journals. Export a backup first.</Label>
        <View style={fill}><Button compact tone="danger" disabled={locked||!data.books.length} onPress={()=>{type("");resetStep(1)}}>Delete Library</Button></View>
      </View>
    </Card>
    {!!message&&<View style={row}><Label style={{...fill,fontSize:12}}>{message}</Label>{active.current&&<Button compact tone="soft" onPress={()=>{active.current?.abort();status("Cover lookup cancelled. No changes applied.");}}>Cancel</Button>}</View>}
    {!!reset&&<Popup title={"Delete Library · "+reset+" of 4"} close={()=>resetStep(0)}>
      <Label>{reset===1?"Delete all "+data.books.length+" books, wishlists and their reading journals on this device?":reset===2?"Have you exported a full backup? Cloud records and saved year reports are not deleted.":reset===3?"Type DELETE LIBRARY to confirm.":"Delete the entire book collection now? A recovery copy will be kept."}</Label>
      {reset===3&&<Field title="Confirmation" value={phrase} set={type} autoCapitalize="characters" autoCorrect={false}/>}
      <View style={{...row,justifyContent:"flex-end"}}>
        <Button compact tone="soft" onPress={()=>resetStep(0)}>Cancel</Button>
        <Button compact tone="danger" disabled={locked||(reset===3&&phrase!=="DELETE LIBRARY")} onPress={()=>{if(reset<4)resetStep(reset+1);else{resetStep(0);run(async()=>{if(await save(clearBooks,undefined,"replace")){after();status("Library deleted. A recovery copy is available.");}})}}}>{reset===4?"Delete Library":reset===2?"Backup Confirmed":"Continue"}</Button>
      </View>
    </Popup>}
  </Body>;
}
