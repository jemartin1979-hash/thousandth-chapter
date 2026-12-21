import React,{useEffect,useRef,useState} from "react";
import {View,Image,Pressable,useWindowDimensions} from "react-native";
import {Button,Label,useApp,row,fill} from "./ui";
import {Popup} from "./Popup";
import {adminCoverRequest as catalogCoverRequest} from "../admin/transport";
import {approvedCoverData} from "./catalogCoverWire";
import {catalogCoverFromProvider} from "./catalog";
export function CatalogSubmittedCovers({disabled=false,request=catalogCoverRequest}){
 const {account,t}=useApp(),{height,width}=useWindowDimensions();
 const [open,setOpen]=useState(false),[stage,setStage]=useState("pending"),[page,setPage]=useState(null),[after,setAfter]=useState(""),[detail,setDetail]=useState(null),[decision,setDecision]=useState(""),[loaded,setLoaded]=useState(""),[failed,setFailed]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function run(work){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");
  try{await work()}catch(e){if(alive.current)setError(e?.message||"Catalog review unavailable.")}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const load=(queue,cursor="")=>run(async()=>{
  const result=await request(account,"listSubmittedCovers",{stage:queue,after:cursor});
  if(alive.current){setStage(queue);setAfter(cursor);setPage(result);setDetail(null);setDecision("");setLoaded("");setFailed("")}
 });
 const start=()=>{setOpen(true);setPage(null);setDetail(null);setDecision("");setLoaded("");setFailed("");load("pending")};
 const close=()=>{if(!busy){setOpen(false);setDetail(null);setDecision("")}};
 const inspect=id=>run(async()=>{
  const result=await request(account,"submittedCoverDetails",{id});
  if(alive.current){setDetail(result);setDecision("");setLoaded("");setFailed("")}
 });
 const item=detail?.item,existing=detail?.verified?.cover||"";
 const image=stage==="pending"?item?.image:detail?.active?existing:"";
 const replacing=!!existing&&existing!==image;
 const canApprove=stage==="pending"&&detail?.canApprove&&approvedCoverData(image)&&loaded===image&&failed!==image;
 const action=()=>run(async()=>{
  if(!detail?.revision||!item?.id||decision==="approveSubmittedCover"&&!canApprove||decision==="removeSubmittedCover"&&!detail.active||decision==="rejectSubmittedCover"&&stage!=="pending")return;
  await request(account,decision,{id:item.id,expected:detail.revision,...(decision==="approveSubmittedCover"?{replaceExisting:replacing}:{})});
  if(alive.current){setPage({...page,items:page.items.filter(x=>x.id!==item.id)});setDetail(null);setDecision("");setLoaded("");setFailed("")}
 });
 const previewWidth=Math.min(210,width-76,Math.max(100,height*.26));
 const existingSafe=approvedCoverData(existing)||catalogCoverFromProvider(existing);
 const confirmLabel=decision==="approveSubmittedCover"?(replacing?"Replace Catalog Cover?":"Approve Catalog Cover?"):decision==="rejectSubmittedCover"?"Reject Submitted Cover?":"Remove Published Cover?";
 return <>
  <Button compact tone="soft" disabled={disabled||busy} onPress={start}>Submitted Covers</Button>
  {open&&<Popup title={decision?confirmLabel:detail?"Review Submitted Cover":"Submitted Covers"} close={close} actions={<>
   <Button small tone="soft" disabled={busy} onPress={()=>decision?setDecision(""):detail?setDetail(null):close()}>{decision?"Cancel":detail?"Back":"Close"}</Button>
   {decision?<Button small disabled={busy||decision==="approveSubmittedCover"&&!canApprove} tone={decision==="approveSubmittedCover"?"save":"danger"} onPress={action}>{decision==="approveSubmittedCover"?"Approve":decision==="rejectSubmittedCover"?"Reject":"Remove"}</Button>:detail?<>{stage==="pending"?<><Button small tone="danger" disabled={busy} onPress={()=>setDecision("rejectSubmittedCover")}>Reject</Button><Button small tone="save" disabled={busy||!canApprove} onPress={()=>setDecision("approveSubmittedCover")}>Approve Cover</Button></>:<Button small tone="danger" disabled={busy||!detail.active} onPress={()=>setDecision("removeSubmittedCover")}>Remove Cover</Button>}</>:<>{(!page||after)&&<Button small tone="soft" disabled={busy} onPress={()=>load(stage)}>{after?"First Page":"Retry"}</Button>}{!!page?.next&&<Button small disabled={busy} onPress={()=>load(stage,page.next)}>Next Page</Button>}</>}
  </>}>
   {detail?<><Label bold>{item?.record?.title}</Label><Label>{item?.record?.author}</Label><Label>{item?.record?.isbn}</Label>
    {decision?<Label>{decision==="approveSubmittedCover"?(replacing?"Replace the existing catalog cover with this exact submitted front-cover photo?":"Publish this exact submitted front-cover photo in TTC search?"):decision==="rejectSubmittedCover"?"Reject and delete the submitted image without changing the book's catalog details.":"Remove the currently published submission from TTC search. Personal library copies are not changed."}</Label>:<>
     {approvedCoverData(image)&&failed!==image?<Image testID="submitted-cover-preview" accessibilityLabel="Submitted front cover" source={{uri:image}} resizeMode="contain" style={{width:previewWidth,height:previewWidth*1.46,alignSelf:"center"}} onLoad={()=>setLoaded(image)} onError={()=>setFailed(image)}/>:<Label>Submitted image unavailable.</Label>}
     {stage==="pending"&&<>{!detail.canApprove&&<Label color={t.negative}>Verify the matching ISBN and edition in Catalog Review before approving this photo.</Label>}{replacing&&existingSafe&&<><Label bold>Current catalog cover</Label><Image accessibilityLabel="Current catalog cover" source={{uri:existing}} resizeMode="contain" style={{width:88,height:128,alignSelf:"center"}}/><Label>Approving this submission replaces the current cover.</Label></>}</>}
    </>}
   </>:<>
    <View style={{...row,gap:5}}><Button compact tone={stage==="pending"?"save":"soft"} disabled={busy} onPress={()=>load("pending")}>Pending</Button><Button compact tone={stage==="published"?"save":"soft"} disabled={busy} onPress={()=>load("published")}>Published</Button></View>
    {!!page&&!page.items?.length&&<Label>No {stage} submissions on this page.</Label>}
    {page?.items?.map(x=><Pressable key={x.id} accessibilityRole="button" accessibilityLabel={"Review submitted cover for "+x.record.title} disabled={busy} onPress={()=>inspect(x.id)} style={{...row,gap:8,borderBottomWidth:1,borderBottomColor:t.line,paddingVertical:5}}>
     {approvedCoverData(x.image)&&<Image source={{uri:x.image}} resizeMode="contain" style={{width:58,height:84}}/>}
     <View style={fill}><Label bold>{x.record.title}</Label><Label>{x.record.author}</Label><Label style={{fontSize:12}}>{x.record.isbn}</Label></View>
    </Pressable>)}
   </>}
   {!!error&&<Label color={t.negative}>{error}</Label>}{busy&&<Label>Working…</Label>}
  </Popup>}
 </>;
}
