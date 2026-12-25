import {ISBNLine} from "./ISBNLine";
import {chooseSets,applySets} from "./setLinks";
import React,{useEffect,useRef,useState} from "react";
import {Alert,View,AppState} from "react-native";
import {Body,Button,Card,Cover,Label,Toggle,row,wrap,fill,useApp} from "./ui";
import {Select,formats} from "./Books";
import {exactISBN,existingISBNBooks} from "./existingISBN";
import {updateBook} from "./model";
import {catalogCoverFromProvider} from "./catalog";
import {recoverArt,applyArt} from "./catalogArt";
import {bounded} from "./search";
import {openLibraryCover} from "./openLibraryCovers";
import {CoverLookup,CoverSourceLink} from "./Photos";

export function QuickScan(){
 const {route,data,save,busy,guard,nextScan,replaceScan}=useApp();
 const seed=route.seed;
 const [book,set]=useState(()=>({...seed,format:formats.includes(seed.format)?seed.format:"Paperback",
   owned:false,signed:false,arc:false,tbr:false,wishlist:false,acquired:"",language:seed.language||"English",readings:[],status:"Not started",rating:0}));
 const [checking,wait]=useState(()=>!!(route.onlineEdition&&catalogCoverFromProvider(seed.cover)&&!openLibraryCover(seed.cover)));
 const [dirty,mark]=useState(false);
 const live=useRef(true),lock=useRef(false),request=useRef(null);
 guard.current=dirty?"dirty":null;
 const duplicate=existingISBNBooks(data.books,book.isbn).length>0&&exactISBN(book.isbn)!==route.duplicateApprovedISBN;
 useEffect(()=>{
   live.current=true;
   const ctl=request.current=new AbortController();
   if(checking)bounded(signal=>recoverArt(seed,signal),ctl.signal,6500).catch(()=>null).then(choice=>{
     if(ctl.signal.aborted)return;
     if(choice)set(b=>applyArt(b,seed,choice));
     wait(false);
   });
   return ()=>{live.current=false;ctl.abort()};
 },[]);
 function change(patch){mark(true);set(b=>({...b,...patch}))}
 function commit(again){
   if(lock.current||busy||checking)return;
   const messages=[];
   if(!book.owned)messages.push("Save without an ownership collection?");
   if(duplicate)messages.push("Save another copy of this ISBN?");
   async function proceed(){
     if(!live.current||lock.current||AppState.currentState!=="active")return;
     lock.current=true;
     try{
       const choices=await chooseSets(data,book);
       if(!choices||!live.current)return;
       const ok=await save(d=>{
          const id=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
          updateBook(d,{...book,id,added:new Date().toISOString()});
          applySets(d,id,choices);
       });
       if(ok&&live.current)nextScan(again);
     }finally{lock.current=false}
   }
   if(messages.length)return Alert.alert("Confirm Book",messages.join("\n"),[{text:"Cancel",style:"cancel"},{text:"Save",onPress:proceed}]);
   return proceed();
 }
 return <>
 <Body>
 <Card>
 <View style={row}><Cover book={book} width={105}/><View style={fill}>
 <Label big>{book.title}</Label><Label>{book.author}</Label>{!!book.isbn && <ISBNLine boxed value={book.isbn}/>}
 <CoverSourceLink book={book}/>
 {checking&&<Label>Checking Cover…</Label>}
 </View></View>
 {!checking&&<CoverLookup compact book={book} set={set} automatic={false}/>}
 {duplicate&&<Label bold>This ISBN is already in your library. Save another copy only if intended.</Label>}
 <Select title="Format" options={formats.slice(1)} all={formats[0]} value={book.format===formats[0]?"":book.format} set={v=>change({format:v||formats[0]})}/>
 <Toggle title="I Own This Book" on={book.owned} set={owned=>change(owned?{owned}:{owned,signed:false,arc:false})}/>
 {book.owned&&<>
 <Toggle title="Signed Copy" on={book.signed} set={signed=>change({signed})}/>
 <Toggle title="Advance Reader Copy (ARC)" on={book.arc} set={arc=>change({arc})}/>
 </>}
 <View style={wrap}>
 <Button disabled={busy} tone="soft" onPress={()=>replaceScan("New Book",{...route,seed:book,onlineEdition:checking})}>Full Details</Button>
 <Button disabled={busy} tone="soft" onPress={()=>nextScan(true,false)}>Skip</Button>
 </View>
 <Button disabled={busy} tone="soft" onPress={()=>replaceScan("Series / Boxed Set",{seed:{name:book.title,author:book.author||"",kind:"box",isbn:book.isbn||"",members:[]}})}>This Is A Boxed Set</Button>
 </Card>
 </Body>
 <View style={{...wrap,justifyContent:"center",padding:8}}>
 <Button tone="save" disabled={busy||checking} onPress={()=>commit(true)}>Save &amp; Next</Button>
 <Button tone="save" disabled={busy||checking} onPress={()=>commit(false)}>Save &amp; Finish</Button>
 </View></>
}


