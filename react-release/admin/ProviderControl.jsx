import React,{useEffect,useRef,useState} from "react";
import {View,ActivityIndicator} from "react-native";
import {Body,Button,Card,Label,row,fill,useApp} from "../native/ui";
import {Rocker} from "../native/Preferences";
import {Popup} from "../native/Popup";
import {isBetaOwner} from "../native/owner";
import {adminRequest} from "./transport";
const groups=[
 ["Lookup controls",{external:"External services",catalog:"TTC catalog",imports:"External metadata imports",covers:"External cover retrieval",enrich:"Automatic enrichment"}],
 ["Book information",{google:"Google Books",open:"Open Library",crossref:"Crossref",finna:"Finna · Finland",wikidata:"Wikidata",poland:"National Library of Poland",dnb:"German National Library"}],
 ["Cover images",{googleArt:"Google Books",openArt:"Open Library",publisherArt:"Penguin Random House",otherArt:"Other saved cover URLs"}]
];
const keys=groups.flatMap(([,labels])=>Object.keys(labels));
function checked(v){
 if(!Number.isSafeInteger(v?.revision)||v.revision<0||!v.flags||Object.keys(v.flags).length!==keys.length||
  keys.some(k=>typeof v.flags[k]!=="boolean"))throw Error("Invalid settings");
 return v;
}
export function ProviderControl(){
 const {account,t}=useApp(),lock=useRef(false);
 const [saved,store]=useState(null),[draft,set]=useState(null),[busy,wait]=useState(false),[error,fail]=useState(""),[epoch,retry]=useState(0),[confirm,ask]=useState(false);
 useEffect(()=>{
  const ctl=new AbortController();store(null);set(null);fail("");
  if(!isBetaOwner(account))return;
  adminRequest(account,"betaAdministration",{action:"getBookProviders"},ctl.signal).then(checked).then(v=>{
   if(!ctl.signal.aborted){store(v);set(v.flags)}
  }).catch(()=>{if(!ctl.signal.aborted)fail("Unable to load provider settings.")});
  return ()=>ctl.abort();
 },[account,epoch]);
 if(!isBetaOwner(account))return null;
 async function apply(){
  if(lock.current)return;
  lock.current=true;ask(false);wait(true);
  try{
   const next=checked(await adminRequest(account,"betaAdministration",{action:"setBookProviders",revision:saved.revision,flags:draft}));
   store(next);set(next.flags);
  }catch{fail("Change unconfirmed. Refresh before making further edits.")}
  finally{lock.current=false;wait(false)}
 }
 const changed=draft&&keys.filter(k=>draft[k]!==saved.flags[k]);
 const mode=f=>f.external?"External services enabled":f.catalog?"TTC catalog only":"Manual entry only";
 return <Body compact>
  <Card title="Book Data & Providers" compact>
   {!!error&&<Label color={t.negative}>{error}</Label>}
   {saved?<Label bold>Saved · {mode(saved.flags)} · Revision {saved.revision}</Label>:!error&&<ActivityIndicator/>}
   <Label>Compatible apps refresh settings on demand. Older versions can still contact providers. Personal libraries and Google sign-in are unaffected.</Label>
   <Button small disabled={busy} onPress={()=>retry(n=>n+1)}>Refresh</Button>
   {draft&&<>
    <Button disabled={busy} onPress={()=>set({...draft,external:false,catalog:true})}>TTC catalog only</Button>
    <Button disabled={busy} onPress={()=>set({...draft,external:false,catalog:false})}>Manual entry only</Button>
    <Label>Turning off imports pauses external metadata searches to prevent new imports. Enrichment controls automatic edition completion, recommendations and catalog verification lookups. Google Books starts off pending licensing review. Open ISBN sources supply book details only. Bowker is unconfigured.</Label>
   </>}
  </Card>
  {draft&&groups.map(([title,labels],i)=><Card key={title} title={title} compact>
   {Object.entries(labels).map(([key,label])=>{
    const paused=i===0?!["external","catalog"].includes(key)&&!draft.external:!draft.external||!(i===1?draft.imports:draft.covers);
    return <View key={key} style={row}><Label style={fill}>{label}{paused?" · paused":""}</Label>
     <Rocker on={draft[key]} disabled={busy} label={title+" "+label} set={v=>set(d=>({...d,[key]:v}))}/></View>
   })}
  </Card>)}
  {draft&&<Card title={mode(draft)} compact>
   <Label>{changed.length?changed.length+" unsaved changes":"No pending changes"}</Label>
   <View style={row}><Button disabled={busy||!changed.length} onPress={()=>set(saved.flags)}>Cancel</Button>
   <Button disabled={busy||!!error||!changed.length} onPress={()=>ask(true)}>{busy?"Applying…":"Apply"}</Button></View>
  </Card>}
  {confirm&&draft&&<Popup title="Apply provider settings?" close={()=>ask(false)} actions={<><Button onPress={()=>ask(false)}>Cancel</Button><Button onPress={apply}>Confirm</Button></>}>
   <Label>{mode(draft)}. Changes apply to all supported readers and are recorded in the audit history.</Label>
   {groups.flatMap(([title,labels])=>Object.entries(labels).filter(([key])=>changed.includes(key)).map(([key,label])=><Label key={key}>{title} · {label} {draft[key]?"on":"off"}</Label>))}
  </Popup>}
 </Body>
}
