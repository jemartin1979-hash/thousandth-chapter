import React,{useEffect,useRef,useState} from "react";
import {View,Image,Pressable,FlatList} from "react-native";
import {useApp,Label,Button,BookRow,row,fill} from "./ui";
import {CoverSourceLink} from "./Photos";
import {policy,coverAllowed,coverKey} from "./providerPolicy";
import {openLibraryCovers} from "./openLibraryCoverService";
import {COVER_REVIEW_BATCH,recoverableCover,reviewBatch,validProposal,approvedCoverChange,foundCoverApprovalPending} from "./missingCoverRecovery";
import {FoundCoverReviewRow} from "./FoundCoverApproval";

function ReviewImage({choice,book,ready,onReady}){
 const {t}=useApp();
 return <View style={{width:100,gap:2,alignItems:"center"}}>
  <Image key={choice.url} accessibilityLabel={"Proposed cover for "+book.title}
    source={{uri:choice.url}} resizeMode="contain"
    style={{width:94,height:142,borderRadius:5,backgroundColor:t.line}}
    onLoad={()=>onReady(choice.url,true)} onError={()=>onReady(choice.url,false)}/>
  {!ready&&<Label style={{fontSize:10}}>Preview loading / unavailable</Label>}
 </View>;
}

// The existing Missing Covers list owns discovery and review. No scan writes.
export function MissingCoverReview({visible=true,field,rows=[],page,pager,scrollProps,flags,onPolicy,policyUnavailable=false}){
 const {t,save,busy,open,limited,readOnly}=useApp();
 const [entries,setEntries]=useState(()=>new Map()),[phase,setPhase]=useState(""),
   [message,setMessage]=useState(""),[saving,setSaving]=useState(false);
 const records=useRef(new Map()),active=useRef(null),saveLock=useRef(false);
 const live=useRef(true),shown=useRef(visible);
 shown.current=visible;
 function update(id,entry){
  if(!live.current)return;
  if(entry)records.current.set(id,entry);else records.current.delete(id);
  setEntries(new Map(records.current));
 }
 function pause(){active.current?.abort();active.current=null;if(live.current)setPhase("");}
 useEffect(()=>{live.current=true;return()=>{live.current=false;active.current?.abort();};},[]);
 useEffect(()=>{pause();return()=>{active.current?.abort();active.current=null;};},[visible,page]);
 const eligible=rows.filter(b=>recoverableCover(b,flags)&&!foundCoverApprovalPending(b,flags));
 const unattempted=eligible.filter(b=>!entries.has(b.id));
 const canAct=!limited&&!readOnly&&!busy&&!saving;
 const proposed=field?.missing.filter(b=>entries.get(b.id)?.kind==="found").length||0;
 function finish(ctl){if(active.current===ctl){active.current=null;if(live.current)setPhase("");}}
 function usable(ctl){return live.current&&shown.current&&!ctl.signal.aborted&&active.current===ctl;}
 async function find(){
  if(active.current||!canAct)return;
  const ctl=new AbortController();active.current=ctl;setPhase("search");setMessage("");
  try{
   const available=await policy();
   if(!usable(ctl))return;
   onPolicy(available);
   if(!available.openLibraryCoverDisplay){setMessage("Online cover search is currently unavailable.");return;}
   const queue=reviewBatch(rows.filter(b=>!foundCoverApprovalPending(b,available)),available,new Set(records.current.keys()));
   for(let i=0;i<queue.length;i++){
    if(!usable(ctl))break;
    const b=queue[i];setMessage("Checking "+(i+1)+" of "+queue.length+"…");
    const hit=await openLibraryCovers.findDefault(b,ctl.signal).catch(()=>null);
    if(!usable(ctl))break;
    update(b.id,hit&&validProposal(b,hit)?{kind:"found",original:{...b},choices:[hit],choice:hit,ready:false}:{kind:"missing",original:{...b}});
   }
   if(usable(ctl))setMessage(queue.length?"Review each found cover before saving.":"No more eligible books on this page.");
  }catch{if(usable(ctl))setMessage("Cover search unavailable. Try again later.");}
  finally{finish(ctl);}
 }
 async function alternatives(b,entry){
  if(active.current||!canAct)return;
  const ctl=new AbortController();active.current=ctl;setPhase("alternatives");setMessage("");
  try{
   const available=await policy();
   if(!usable(ctl))return;
   onPolicy(available);
   if(!available.openLibraryCoverDisplay){setMessage("Online cover search is currently unavailable.");return;}
   const hits=await openLibraryCovers.findChoices(entry.original,ctl.signal).catch(()=>[]);
   if(!usable(ctl))return;
   const choices=[...new Map([...(entry.choices||[]),...hits.filter(h=>validProposal(entry.original,h))].map(h=>[h.url,h])).values()].slice(0,6);
   if(!choices.length){setMessage("No usable cover found for this ISBN.");return;}
   const choice=entry.choice||choices[0];
   update(b.id,{...entry,kind:"found",choices,choice,ready:entry.choice?.url===choice.url&&entry.ready,expanded:true});
   if(choices.length===1)setMessage("Only one usable cover found for this ISBN.");
  }catch{if(usable(ctl))setMessage("Cover search unavailable. Try again later.");}
  finally{finish(ctl);}
 }
 async function accept(b,entry){
  if(active.current||!canAct||saveLock.current||!entry.ready||entry.kind!=="found")return;
  saveLock.current=true;setSaving(true);setMessage("");
  try{
   const available=await policy();
   if(!live.current||!shown.current)return;
   onPolicy(available);
   if(approvedCoverChange(b,entry.original,entry.choice,available)===b){
    setMessage("This book or cover availability changed. Review it again before saving.");return;
   }
   const ok=await save(d=>{
    const i=d.books.findIndex(x=>x.id===b.id);
    if(i<0)throw Error("Book no longer exists.");
    const next=approvedCoverChange(d.books[i],entry.original,entry.choice,available);
    if(next===d.books[i])throw Error("Book or source changed. Review again.");
    d.books[i]=next;
   });
   if(live.current&&ok){update(b.id,{kind:"accepted"});setMessage("Cover saved.");}
   else if(live.current)setMessage("Cover was not saved. Try again.");
  }catch{if(live.current)setMessage("Cover was not saved. Review the book again.");}
  finally{saveLock.current=false;if(live.current)setSaving(false);}
 }
 function edit(b){if(saveLock.current||busy||saving)return;pause();open("Edit Book",{id:b.id});}
 if(!visible)return null;
 return <View style={fill}>
   <View style={{gap:4,paddingHorizontal:10,paddingBottom:6}}>
    <Label bold>{field?.missing.length||0} Books Needing Covers</Label>
    {policyUnavailable&&<Label style={{fontSize:11}}>Provider availability could not be confirmed; counts may omit other held covers.</Label>}
    <View style={row}>
     <Label style={{...fill,fontSize:12}}>{proposed?proposed+" to review":eligible.length+" eligible on this page"}</Label>
     <Button compact tone="soft" disabled={!phase&&(!canAct||!unattempted.length)} onPress={phase?()=>{pause();setMessage("Paused. Found covers are ready for review.");}:find}
       >{phase?"Pause Search":entries.size?"Find Next Covers":"Find Missing Covers"}</Button>
    </View>
    {!!message&&<Label style={{fontSize:12}}>{message}</Label>}
    {unattempted.length>0&&<Label style={{fontSize:11}}>Up to {COVER_REVIEW_BATCH} at a time. Approve each cover to save it.</Label>}
   </View>
   <FlatList {...scrollProps} testID="missing-covers-list" data={rows} keyExtractor={b=>String(b.id)}
     style={{...fill,minHeight:0}} contentContainerStyle={{paddingHorizontal:10,paddingBottom:12}}
     initialNumToRender={4} maxToRenderPerBatch={3} windowSize={3}
     ListEmptyComponent={<Label>No matching records need attention.</Label>}
     renderItem={({item:b})=>{
    if(foundCoverApprovalPending(b,flags))return <View key={b.id} style={{paddingVertical:5,borderBottomWidth:1,borderColor:t.line}}>
     <FoundCoverReviewRow book={b} onPolicy={onPolicy} edit={edit}/>
    </View>;
    const entry=entries.get(b.id),candidate=entry?.kind==="found"&&validProposal(b,entry.choice)&&coverAllowed(coverKey(entry.choice.url),entry.choice.url,flags)&&flags?.openLibraryCoverDisplay&&approvedCoverChange(b,entry.original,entry.choice,flags)!==b;
    return <View key={b.id} style={{gap:5,paddingVertical:5,borderBottomWidth:1,borderColor:t.line}}>
     {candidate?<View style={{...row,alignItems:"flex-start"}}>
      <ReviewImage book={b} choice={entry.choice} ready={entry.ready}
       onReady={(url,ready)=>{const e=records.current.get(b.id);if(e?.choice?.url===url&&e.ready!==ready)update(b.id,{...e,ready});}}/>
      <View style={{...fill,gap:4,minWidth:0}}>
       <Label bold>{b.title||"Untitled"}</Label><Label style={{fontSize:12}}>{b.author||"Unknown author"}</Label>
       <Label style={{fontSize:11}}>ISBN {b.isbn}</Label>
       <CoverSourceLink book={{...b,cover:entry.choice.url}}/>
       <View style={{flexDirection:"row",flexWrap:"wrap",gap:4}}>
        <Button compact tone="save" disabled={!canAct||!!phase||!entry.ready} onPress={()=>accept(b,entry)}>Apply Found Cover</Button>
        <Button compact tone="soft" disabled={!canAct||!!phase} onPress={()=>alternatives(b,entry)}>Other Covers</Button>
        <Button compact tone="soft" disabled={!canAct||!!phase} onPress={()=>update(b.id,{...entry,kind:"skipped"})}>Skip</Button>
       </View>
      </View>
     </View>:<BookRow small compact book={b} action={()=>edit(b)}/>}
     {candidate&&entry.expanded&&entry.choices.length>1&&<View style={{flexDirection:"row",flexWrap:"wrap",gap:5}}>
      {entry.choices.map((c,i)=><Pressable key={c.url} accessibilityRole="button" accessibilityLabel={"Preview cover "+(i+1)+" for "+b.title}
        accessibilityState={{selected:c.url===entry.choice.url,disabled:!!phase||saving}} disabled={!!phase||saving}
        style={{borderWidth:2,borderColor:c.url===entry.choice.url?t.green:t.line,padding:3,borderRadius:6}}
        onPress={()=>update(b.id,{...entry,choice:c,ready:c.url===entry.choice.url&&entry.ready})}>
       <Image source={{uri:c.url}} resizeMode="contain" style={{width:54,height:82}}/>
      </Pressable>)}
     </View>}
     {!candidate&&entry?.kind==="missing"&&<View style={row}><Label style={{...fill,fontSize:11}}>No usable cover found</Label><Button compact tone="soft" disabled={!canAct||!!phase||!recoverableCover(b,flags)} onPress={()=>alternatives(b,entry)}>Other Covers</Button></View>}
     {!candidate&&entry?.kind==="skipped"&&<View style={row}><Label style={{...fill,fontSize:11}}>Skipped</Label><Button compact tone="soft" disabled={!canAct||!!phase} onPress={()=>update(b.id,null)}>Review Again</Button></View>}
     {!candidate&&(!entry||entry.kind==="found")&&!recoverableCover(b,flags)&&<Label style={{fontSize:11}}>Edit book to add or choose a cover.</Label>}
     {!candidate&&entry?.kind==="found"&&recoverableCover(b,flags)&&<Button compact tone="soft" disabled={!canAct||!!phase} onPress={()=>update(b.id,null)}>Review Again</Button>}
    </View>;
   }}/>
   {pager?.({disabled:saving||busy,onChange:()=>{pause();setMessage("");}})}
 </View>;
}
