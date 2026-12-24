import React from "react";
import {View} from "react-native";
import {Button,Label,Cover,useApp,row,fill} from "./ui";
import {CoverSourceLink} from "./Photos";
import {policy} from "./providerPolicy";
import {decodedRetainedCover,foundCoverApprovalPending,approveRetainedFoundCover,retainedFoundCover} from "./missingCoverRecovery";

// The proof comes from the already rendered Cover, not a second network
// lookup, link presence, or a guessed ISBN URL.
export function useLoadedFoundCover(book){
 const [loaded,setLoaded]=React.useState(null);
 return {loaded,onImageLoad:(event,url)=>{
  const source=event?.nativeEvent?.source;
  const proof={original:{...book},url,width:source?.width??event?.nativeEvent?.target?.naturalWidth,height:source?.height??event?.nativeEvent?.target?.naturalHeight};
  setLoaded(decodedRetainedCover(book,book,proof)?proof:null);
 },onImageError:()=>setLoaded(null)};
}

export function useFoundCoverApproval({book,saved,loaded,onApplied,onPolicy}){
 const {save,busy,limited,readOnly}=useApp();
 const [saving,setSaving]=React.useState(false),[message,setMessage]=React.useState("");
 const lock=React.useRef(false),mounted=React.useRef(true);
 React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const proposal=decodedRetainedCover(book,saved,loaded);
 const available=!!proposal&&foundCoverApprovalPending(saved,{openLibraryCoverDisplay:true});
 const canApply=available&&!saving&&!busy&&!limited&&!readOnly;
 async function apply(){
  if(!canApply||lock.current)return false;
  lock.current=true;setSaving(true);setMessage("");
  try{
   const flags=await policy();
   if(!mounted.current)return false;
   onPolicy?.(flags);
   if(approveRetainedFoundCover(saved,saved,loaded,flags)===saved){
    setMessage("Cover availability changed. Try again.");return false;
   }
   let applied;
   const ok=await save(d=>{
    const i=d.books.findIndex(x=>x.id===saved.id);
    if(i<0)throw Error("Book no longer exists.");
    const current=d.books[i],next=approveRetainedFoundCover(current,saved,loaded,flags);
    if(next===current)throw Error("Book or cover changed. Review again.");
    d.books[i]=next;applied=next;
   });
   if(!mounted.current)return !!ok;
   if(ok&&applied){onApplied?.(applied,saved);setMessage("Cover applied.");return true;}
   setMessage("Cover was not saved. Try again.");return false;
  }catch{if(mounted.current)setMessage("Cover was not saved. Review the book again.");return false;}
  finally{lock.current=false;if(mounted.current)setSaving(false);}
 }
 return {available,canApply,saving,message,apply};
}
export function ApplyFoundCoverButton({approval}){
 if(!approval.available&&!approval.message)return null;
 return <View style={{gap:3}}>
  {approval.available&&<Button compact tone="save" disabled={!approval.canApply} onPress={approval.apply}>{approval.saving?"Applying Cover…":"Apply Found Cover"}</Button>}
  {!!approval.message&&<Label style={{fontSize:11}}>{approval.message}</Label>}
 </View>;
}
export function FoundCoverReviewRow({book,onPolicy,edit}){
 const proof=useLoadedFoundCover(book);
 const approval=useFoundCoverApproval({book,saved:book,loaded:proof.loaded,onPolicy});
 const ref=retainedFoundCover(book);
 return <View style={{...row,alignItems:"flex-start"}}>
  <Cover book={book} width={88} onImageLoad={proof.onImageLoad} onImageError={proof.onImageError}/>
  <View style={{...fill,minWidth:0,gap:4}}>
   <Label bold>{book.title||"Untitled"}</Label>
   <Label style={{fontSize:12}}>{book.author||"Unknown author"}</Label>
   <CoverSourceLink book={{...book,cover:ref}}/>
   <ApplyFoundCoverButton approval={approval}/>
   {!approval.available&&!approval.message&&<Label style={{fontSize:11}}>The preview must load before applying.</Label>}
   <Button compact tone="soft" disabled={approval.saving} onPress={()=>edit(book)}>Choose Cover</Button>
  </View>
 </View>;
}
