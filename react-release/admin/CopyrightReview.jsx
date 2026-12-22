import React,{useRef,useState} from "react";
import {View} from "react-native";
import {Button,Field,Label,useApp} from "../native/ui";
import {Popup} from "../native/Popup";
import {adminRequest} from "./transport";
const labels={cover:"Cover image",description:"Book description",signaturePhoto:"Signature photo"};
export function CopyrightReview({member}){
 const {account,t}=useApp(),lock=useRef(false);
 const [open,show]=useState(false),[caseId,assign]=useState(""),[target,find]=useState(""),[byId,mode]=useState(false);
 const [report,display]=useState(null),[selection,select]=useState(null),[confirm,type]=useState(""),[busy,wait]=useState(false),[message,say]=useState("");
 function clear(){display(null);select(null);type("");say("")}
 function close(){if(!lock.current){clear();show(false);find("");assign("")}}
 const valid=/^[-A-Za-z0-9_]{4,60}$/.test(caseId)&&(byId?/^[A-Za-z0-9_-]{1,128}$/:/^(?:[0-9]{9}[0-9X]|[0-9]{13})$/).test(target);
 async function run(remove){
  if(lock.current||!valid||(remove&&(!selection||confirm!=="REMOVE "+caseId)))return;
  lock.current=true;wait(true);say("");
  try{
   const payload=remove?{action:"removeLibraryField",bookId:selection.bookId,field:selection.field,expected:selection.revision,confirm}:
    {action:"reviewLibraryFields",[byId?"bookId":"isbn"]:target};
   const result=await adminRequest(account,"betaAdministration",{...payload,uid:member.uid,caseId});
   if(remove){
    if(result.caseId!==caseId||result.removed!==selection.field)throw Error();
    clear();say("Removed "+labels[result.removed]+" from this cloud book. Case "+caseId+" recorded.");
   }else display(result);
  }catch{clear();say("Request unconfirmed. Sign in again and review the current book before continuing.")}
  finally{lock.current=false;wait(false)}
 }
 return <>
  <Button small tone="soft" onPress={()=>show(true)}>Copyright Review</Button>
  {open&&<Popup keyboard title="Copyright Review" close={close} actions={<Button disabled={busy} onPress={close}>Close</Button>}>
   <Label bold>{member.email||member.uid}</Label>
   <Label>Use only for a documented claim. Sign in within five minutes of review. Each lookup and removal is logged.</Label>
   {!selection?<>
    <Field title="Case reference" value={caseId} editable={!busy} set={v=>{clear();assign(v.trim())}} maxLength={60} placeholder="Case ID only, no personal details"/>
    <Button small disabled={busy} onPress={()=>{clear();mode(!byId);find("")}}>{byId?"Use ISBN":"Use Book ID"}</Button>
    <Field title={byId?"Exact Book ID":"Exact ISBN"} value={target} editable={!busy} set={v=>{clear();find(byId?v.trim():v.replace(/[\s-]/g,"").toUpperCase())}} autoCapitalize="none"/>
    <Button disabled={!valid||busy} onPress={()=>run(false)}>Review matching fields</Button>
    {report?.more&&<Label>Showing five copies. Use the exact book ID to narrow the review.</Label>}
    {report?.matches?.length===0&&<Label>No matching cloud books.</Label>}
    {report?.matches?.map(book=><View key={book.bookId} style={{gap:6}}>
     <Label bold>{book.title} · {book.isbn}</Label><Label>Book ID {book.bookId}</Label>
     {!book.fields.length&&<Label>No eligible fields.</Label>}
     {book.fields.filter(k=>Object.hasOwn(labels,k)).map(field=><Button small key={field} disabled={busy} onPress={()=>select({...book,field})}>{"Review "+labels[field]}</Button>)}
    </View>)}
   </>:<>
    <Label bold>{selection.title} · {selection.isbn} · {selection.bookId}</Label>
    <Label color={t.negative}>Permanently remove only this field from the cloud record?</Label>
    <Label bold>{labels[selection.field]}</Label>
    <Label>No undo. Existing device copies, exports and backups may remain. Check the claim and exact copy first.</Label>
    <Field title={"Type REMOVE "+caseId} value={confirm} editable={!busy} set={type} autoCapitalize="none"/>
    <Button tone="danger" disabled={busy||confirm!=="REMOVE "+caseId} onPress={()=>run(true)}>Remove this field</Button>
    <Button disabled={busy} onPress={()=>{select(null);type("")}}>Cancel removal</Button>
   </>}
   {!!message&&<Label>{message}</Label>}
  </Popup>}
 </>
}
