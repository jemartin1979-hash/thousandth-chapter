import React,{useEffect,useRef,useState} from "react";
import {View,Pressable} from "react-native";
import {Button,Cover,Label,Toggle,row,fill,wrap,useApp} from "./ui";
import {Popup} from "./Popup";
import {userError} from "../port/userError";
import {existingISBNBooks,membershipSummary,customGroups,memberFields,memberLabels,changeMembership,applyExistingMembership} from "./existingISBN";

export function ExistingISBNPopup({isbn,preferredId,close,viewBook,addCopy,onSaved,allowNew=true}){
 const {data,t,save,busy,startupPending,readOnly}=useApp();
 const matches=existingISBNBooks(data.books,isbn);
 const [selected,select]=useState(()=>matches.some(b=>b.id===preferredId)?preferredId:matches.length===1?matches[0].id:null);
 const [editing,setEditing]=useState(null),[saving,setSaving]=useState(false);
 const lock=useRef(false),live=useRef(true);
 const [error,setError]=useState("");
 useEffect(()=>{live.current=true;return ()=>{live.current=false}},[]);
 const book=matches.find(b=>b.id===selected);
 const summary=book?membershipSummary(data,book):null;
 const disabled=busy||saving||startupPending||readOnly;
 const dismiss=()=>{if(!lock.current&&!busy)close()};
 async function apply(next,expected=summary?.state){
  if(lock.current||disabled||!book||!expected)return;
  lock.current=true;setSaving(true);setError("");
  try{
   const ok=await save(d=>applyExistingMembership(d,isbn,book.id,expected,next));
   if(ok&&live.current)onSaved(book.title);
  }catch(e){if(live.current)setError(userError(e));}
  finally{lock.current=false;if(live.current)setSaving(false)}
 }
 const header=book?<View style={row}>
  <Cover book={book} width={62}/>
  <View style={fill}><Label bold>{book.title}</Label>{!!book.author&&<Label>{book.author}</Label>}
   <Label style={{fontSize:12}}>{[book.isbn,book.format].filter(Boolean).join(" · ")}</Label>
   <View style={wrap}>{summary.labels.map((label,i)=><View key={i} style={{borderRadius:12,borderColor:t.border,borderWidth:1,paddingHorizontal:6,paddingVertical:2}}><Label style={{fontSize:11}}>{label}</Label></View>)}</View>
  </View>
 </View>:null;
 return <Popup title={editing?"Manage Collections":"Book Already In Your Library"} close={dismiss} actions={editing?<>
  <Button compact disabled={disabled} tone="soft" onPress={()=>setEditing(null)}>Cancel</Button>
  <Button compact disabled={disabled||!book} tone="save" onPress={()=>apply(editing.draft,editing.original)}>Apply</Button>
 </>:<>
  {book&&!summary.state.owned&&!summary.state.borrowed&&<Button compact disabled={disabled} tone="save" onPress={()=>apply(changeMembership(summary.state,"owned",true))}>Add To Owned</Button>}
  {book&&!summary.state.wishlist&&!summary.state.owned&&<Button compact disabled={disabled} onPress={()=>apply(changeMembership(summary.state,"wishlist",true))}>Add To Wishlist</Button>}
  {book&&!summary.state.tbr&&<Button compact disabled={disabled} onPress={()=>apply(changeMembership(summary.state,"tbr",true))}>Add To TBR</Button>}
  {book&&<Button compact disabled={disabled} onPress={()=>setEditing({original:summary.state,draft:summary.state})}>Manage Collections</Button>}
  {book&&<Button compact disabled={disabled} tone="soft" onPress={()=>viewBook(book)}>View Existing Book</Button>}
  {book&&allowNew&&(summary.state.owned||summary.state.borrowed||matches.length>1)&&<Button compact disabled={disabled} tone="soft" onPress={()=>addCopy(book)}>Add Another Copy</Button>}
  <Button compact disabled={disabled} tone="soft" onPress={dismiss}>Cancel</Button>
 </>}>
  {matches.length>1&&!editing&&<>
   <Label>Multiple copies match this ISBN. Select the record to update.</Label>
   {matches.map((b,i)=><Pressable key={b.id} accessibilityRole="button" accessibilityState={{selected:b.id===selected}} accessibilityLabel={"Select Copy "+(i+1)+" · "+b.title} disabled={disabled}
    onPress={()=>select(b.id)} style={{borderWidth:1,borderColor:b.id===selected?t.accentFill:t.border,borderRadius:8,padding:6}}>
    <Label bold>Copy {i+1} · {b.title}</Label><Label>{[b.format,...membershipSummary(data,b).labels].filter(Boolean).join(" · ")||"Not Owned"}</Label>
   </Pressable>)}
  </>}
  {header}
  {!!error&&<Label color={t.negative}>{error}</Label>}
  {!matches.length?<Label>This book is no longer in your library. Search again.</Label>:book&&!editing?<Label>{summary.message}</Label>:null}
  {!!editing&&book&&<>
   {memberFields.filter(k=>k!=="owned"||!editing.original.borrowed).map(k=><Toggle key={k} title={k==="tbr"?"To Be Read":memberLabels[k]} on={editing.draft[k]} set={v=>{if(!disabled)setEditing(old=>({...old,draft:changeMembership(old.draft,k,v)}))}}/>)}
   {editing.original.borrowed&&<Label>Borrowed status is managed from the book's details.</Label>}
   {customGroups(data).map(c=><Toggle key={c.id} title={c.name} on={editing.draft.custom.includes(c.id)} set={v=>{if(!disabled)setEditing(old=>({...old,draft:{...old.draft,custom:v?[...new Set([...old.draft.custom,c.id])].sort():old.draft.custom.filter(id=>id!==c.id)}}))}}/>)}
  </>}
 </Popup>;
}
