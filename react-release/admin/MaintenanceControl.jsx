import React,{useEffect,useState} from "react";
import {View,ActivityIndicator} from "react-native";
import {Body,Button,Card,Field,Label,row,fill,useApp} from "../native/ui";
import {Rocker} from "../native/Preferences";
import {isBetaOwner} from "../native/owner";
import {maintenanceMessage,DEFAULT_MAINTENANCE_MESSAGE} from "../native/maintenancePolicy";
import {readMaintenance,saveMaintenance} from "./transport";
import {Popup} from "../native/Popup";
export function MaintenanceControl(){
 const {account,t}=useApp();
 const [saved,store]=useState(null),[draft,set]=useState(null),[busy,wait]=useState(false),[error,fail]=useState(""),[epoch,retry]=useState(0),[confirm,setConfirm]=useState(false);
 useEffect(()=>{let active=true;store(null);set(null);fail("");
  if(!isBetaOwner(account))return;
  readMaintenance(account,epoch>0).then(v=>{if(active){store(v);set(v)}}).catch(()=>{if(active)fail("Unable to load maintenance settings.")});
  return ()=>{active=false};
 },[account,epoch]);
 if(!isBetaOwner(account))return null;
 async function apply(){
  setConfirm(false);wait(true);fail("");
  try{const next=await saveMaintenance(account,draft);store(next);set(next)}
  catch{fail("Unable to confirm the change. Refresh to check the saved status.")}
  finally{wait(false)}
 }
 const changed=draft&&saved&&(draft.enabled!==saved.enabled||maintenanceMessage(draft.message)!==saved.message);
 return <Body compact>
  <Card title="Database Maintenance" compact>
   {!draft?<>{error?<Label color={t.negative}>{error}</Label>:<ActivityIndicator/>}<Button disabled={!error} onPress={()=>retry(n=>n+1)}>Retry</Button></>:<>
    <Label bold color={saved.enabled?t.negative:t.positive}>{saved.enabled?"Standard user access is blocked":"Standard user access is enabled"}</Label>
    <View style={row}><Label style={fill} bold>Disable Standard User Access</Label><Rocker on={draft.enabled} disabled={busy} label="Disable Standard User Access" set={enabled=>set(v=>({...v,enabled}))}/></View>
    <Field title="Maintenance message" value={draft.message===DEFAULT_MAINTENANCE_MESSAGE?"":draft.message} set={message=>set(v=>({...v,message}))} placeholder={DEFAULT_MAINTENANCE_MESSAGE} maxLength={500} multiline compact editable={!busy}/>
    <Label style={{fontSize:13}}>Your owner account stays accessible. This message is shown to blocked members.</Label>
    <View style={{...row,justifyContent:"space-between"}}><Button disabled={busy} onPress={()=>retry(n=>n+1)}>Refresh</Button><Button disabled={busy||!changed} onPress={()=>draft.enabled!==saved.enabled?setConfirm(true):apply()}>{busy?"Applying…":"Apply"}</Button></View>
    {!!error&&<Label color={t.negative}>{error}</Label>}
   </>}
  </Card>
  {confirm&&<Popup title={draft.enabled?"Block standard users?":"Restore standard user access?"} close={()=>setConfirm(false)} actions={<><Button tone="soft" onPress={()=>setConfirm(false)}>Cancel</Button><Button tone="danger" onPress={apply}>Confirm</Button></>}><Label>{draft.enabled?maintenanceMessage(draft.message):"Members will be able to reconnect."}</Label></Popup>}
 </Body>
}
