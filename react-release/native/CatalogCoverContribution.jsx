import React,{useState,useRef,useEffect} from "react";
import {View,Image,useWindowDimensions} from "react-native";
import {Button,Label,useApp,row,fill} from "./ui";
import {Popup} from "./Popup";
import {catalogCoverRequest} from "./catalogCoverRequest";
import {prepareCatalogCover} from "./prepareCatalogCover";
import {catalogCoverStatusText,localCoverPhoto} from "./catalogCoverWire";
import {validISBN,cleanISBN,normISBN} from "../port/core";
import {betaCandidate} from "./releaseChannel";
// The review backend is not live yet; do not expose unavailable submit/status routes.
const submittedCoverEnabled=betaCandidate&&process.env.EXPO_PUBLIC_TTC_CATALOG_SUBMISSION_ENABLED==="true";

function useCoverAction(){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function run(work){
  if(lock.current)return false;
  lock.current=true;setBusy(true);setError("");
  try{await work(()=>alive.current);return true}catch(e){if(alive.current)setError(e?.message||"Catalog cover action unavailable.");return false}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return {busy,error,run};
}
export function CatalogCoverContribution({book,request=catalogCoverRequest,prepare=prepareCatalogCover,enabled=submittedCoverEnabled}){
 const {account,t}=useApp(),{width,height}=useWindowDimensions();
 const [open,setOpen]=useState(false),[status,setStatus]=useState(null),[confirm,setConfirm]=useState(false);
 const {busy,error,run}=useCoverAction();
 const eligible=enabled&&account?.uid&&book?.id&&book.title&&book.author&&validISBN(cleanISBN(book.isbn||""));
 if(!eligible)return null;
 const isbn=normISBN(book.isbn),canSubmit=localCoverPhoto(book.cover)&&["none","rejected","removed","replaced","withdrawn"].includes(status?.status);
 const canWithdraw=["underReview","approved"].includes(status?.status);
 const refresh=()=>run(async active=>{const value=await request(account,"catalogCoverStatus",{isbn});if(active())setStatus(value)});
 const start=()=>{setOpen(true);setStatus(null);setConfirm(false);refresh()};
 const close=()=>{if(!busy){setOpen(false);setConfirm(false)}};
 const submit=()=>run(async active=>{
  if(!canSubmit)return;
  const image=await prepare(book.cover);
  const value=await request(account,"submitCatalogCover",{coverBookId:book.id,isbn,title:book.title,author:book.author,confirmedCatalogUse:true,image});
  if(active())setStatus(value);
 });
 const withdraw=()=>run(async active=>{
  if(!canWithdraw||!status.revision)return;
  await request(account,"withdrawCatalogCover",{isbn,expected:status.revision});if(active()){setStatus({status:"withdrawn"});setConfirm(false)}
 });
 return <>
  <Button compact tone="soft" testID="catalog-submit-open" onPress={start}>Catalog Cover Submission</Button>
  {open&&<Popup title={confirm?"Withdraw Catalog Cover?":"Submit Cover for Review"} close={close} actions={<>
    <Button small tone="soft" disabled={busy} onPress={()=>confirm?setConfirm(false):close()}>{confirm?"Cancel":"Close"}</Button>
    {!status&&!busy?<Button small onPress={refresh}>Retry</Button>:confirm?<Button small tone="danger" disabled={busy} onPress={withdraw}>Withdraw</Button>:canWithdraw?<Button small tone="danger" disabled={busy} onPress={()=>setConfirm(true)}>Withdraw Cover</Button>:canSubmit?<Button small tone="save" disabled={busy} onPress={submit}>Submit Cover</Button>:null}
   </>}>
   <Label bold>{book.title}</Label><Label>{isbn}</Label>
   {!!status&&<Label color={status.status==="approved"?t.positive:t.ink}>{catalogCoverStatusText(status.status)}</Label>}
   {confirm?<Label>Remove this submission and its catalog cover if published. Your own library photo stays unchanged. Copies already saved by other readers may remain.</Label>:<>
    {localCoverPhoto(book.cover)&&<Image accessibilityLabel="Cover selected for catalog submission" source={{uri:book.cover}} resizeMode="contain" style={{width:Math.min(200,width-72),height:Math.min(260,height*.36),alignSelf:"center"}}/>}
    {canSubmit?<Label>This sends only the cropped front-cover image for owner review. If approved it can appear in TTC searches. Submit only an image you have permission to share; no personal information.</Label>:status?.status==="underReview"?<Label>The owner must approve this cover before it can appear in searches.</Label>:status&&!localCoverPhoto(book.cover)?<Label>Save a front-cover photo in this book before submitting.</Label>:null}
   </>}
   {!!error&&<Label color={t.negative}>{error}</Label>}
   {busy&&<Label>Working…</Label>}
  </Popup>}
 </>;
}
export function MyCatalogCovers({request=catalogCoverRequest,enabled=submittedCoverEnabled}){
 const {account,t}=useApp(),[open,setOpen]=useState(false),[page,setPage]=useState(null),[after,setAfter]=useState(""),[selected,select]=useState(null);
 const {run,busy,error}=useCoverAction();
 if(!enabled||!account?.uid)return null;
 const load=cursor=>run(async active=>{const result=await request(account,"listMyCatalogCovers",{after:cursor});if(active()){setPage(result);setAfter(cursor);select(null)}});
 const start=()=>{setOpen(true);setPage(null);setAfter("");select(null);load("")};
 const close=()=>{if(!busy){setOpen(false);select(null)}};
 const withdraw=()=>run(async active=>{
  if(!selected)return;
  await request(account,"withdrawCatalogCover",{isbn:selected.record.isbn,expected:selected.revision});
  if(active()){setPage({...page,items:page.items.filter(x=>x.id!==selected.id)});select(null)}
 });
 return <>
  <Button compact tone="soft" onPress={start}>My Catalog Cover Submissions</Button>
  {open&&<Popup title={selected?"Withdraw Catalog Cover?":"My Catalog Covers"} close={close} actions={<>
   <Button small tone="soft" disabled={busy} onPress={()=>selected?select(null):close()}>{selected?"Cancel":"Close"}</Button>
   {selected?<Button small tone="danger" disabled={busy} onPress={withdraw}>Withdraw</Button>:<>{(after||!page)&&<Button small tone="soft" disabled={busy} onPress={()=>load("")}>{after?"First Page":"Retry"}</Button>}{!!page?.next&&<Button small disabled={busy} onPress={()=>load(page.next)}>Next Page</Button>}</>}
  </>}>
   {selected?<><Label bold>{selected.record.title}</Label><Label>Remove this submission and any currently published image. It does not delete your personal book or photos.</Label></>:<>
    {!!page&&!page.items?.length&&<Label>No submissions on this page.</Label>}
    {page?.items?.map(x=><View key={x.id} style={{...row,alignItems:"center",borderBottomWidth:1,borderBottomColor:t.line,paddingVertical:4,gap:4}}>
      <View style={fill}><Label bold>{x.record.title}</Label><Label style={{fontSize:12}}>{x.record.isbn} · {catalogCoverStatusText(x.status)}</Label></View>
      <Button small tone="soft" disabled={busy} onPress={()=>select(x)}>Withdraw</Button>
    </View>)}
   </>}
   {!!error&&<Label color={t.negative}>{error}</Label>}{busy&&<Label>Working…</Label>}
  </Popup>}
 </>;
}
