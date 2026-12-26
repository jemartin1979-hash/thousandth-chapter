import { Popup } from "./Popup";
import { Inbox } from "./Inbox";
import { recordNotice, historyFor } from "./notices";
import React, { useState } from "react";
import { View, Alert, Pressable, Text, TextInput, Platform } from "react-native";
import Svg, { Path } from "react-native-svg";
import {
  Body,Band,
  Card,
  Label,
  Button,
  Choices,
  Field,
  useApp,
  row,
  fill,
  wrap,
} from "./ui";
import { alertGroups, alertPreference, pushCategories } from "./transfers";
export function stageAlert(values, changes, kind, channel, value) {
  if (
    !Object.hasOwn(pushCategories, kind) ||
    !["push", "email"].includes(channel) ||
    typeof value !== "boolean"
  )
    throw Error("Invalid alert setting.");
  const key = (channel === "email" ? "email_" : "") + kind;
  const next = { ...changes };
  if (value === alertPreference(values, kind, channel)) delete next[key];
  else next[key] = value;
  return next;
}
export const masterEnabled = values => values.notificationsEnabled !== false;
export function stageMaster(values, changes, enabled) {
  const next={...changes};
  if (enabled===masterEnabled(values)) delete next.notificationsEnabled;
  else next.notificationsEnabled=enabled;
  return next;
}
export function defaultChanges(values) {
  let next = stageMaster(values, {}, true);
  for (const kind of Object.keys(pushCategories))
    for (const channel of ["email", "push"])
      next = stageAlert(
        values,
        next,
        kind,
        channel,
        alertPreference({}, kind, channel),
      );
  return next;
}
const onGreen="#246b48"; // Same as the existing Save/Apply buttons.
const columnWidth=52;
const glyphs={
  bell:"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4M2 9a9 9 0 0 1 3-6M22 9a9 9 0 0 0-3-6",
  muted:"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4M2 2l20 20",
  test:"M22 2 9 15M22 2 15 22l-6-7-7-6 20-7Z",
  history:"M3 12a9 9 0 1 0 3-7M3 4v6h6M12 7v5l4 2",
  reset:"M3 12a9 9 0 1 0 3-7M3 4v6h6",
};
function IconAction({name,label,color,onPress,disabled}){
  const {t}=useApp();
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityHint="Long press for description" disabled={disabled}
    onPress={onPress} onLongPress={()=>Alert.alert(label)}
    style={({pressed})=>({width:31,minHeight:35,alignItems:"center",justifyContent:"center",
      opacity:disabled?.42:pressed?.55:1})}>
    <NotificationGlyph name={name} color={color}/>
  </Pressable>;
}
export function RockerSample({on}){
  const {t}=useApp();
  return <View style={{height:21,flexDirection:"row",backgroundColor:t.line,borderWidth:1,
      borderColor:t.border,borderRadius:5,padding:2}}>
      {[false,true].map(v=><View key={String(v)} style={{flex:1,alignItems:"center",
        justifyContent:"center",borderRadius:3,backgroundColor:on===v?(v?onGreen:"#727272"):"transparent"}}>
        <Text allowFontScaling={false} style={{fontSize:9,fontWeight:"700",color:on===v?"#fff":t.ink}}>
          {v?"ON":"OFF"}
        </Text>
      </View>)}
    </View>;
}
export function Rocker({on,disabled,label,set}){
  return <Pressable accessibilityRole="switch" accessibilityLabel={label}
    accessibilityState={{checked:on,disabled:!!disabled}} disabled={disabled}
    onPress={()=>set(!on)} style={{width:columnWidth,minHeight:30,justifyContent:"center",opacity:disabled?.4:1}}>
      <RockerSample on={on}/>
  </Pressable>;
}
export function NotificationGlyph({name,color,size=20}){
  const {t}=useApp();
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d={glyphs[name]} stroke={color||t.ink} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>;
}
export function Alerts({ children }) {
  const { data, save, guard, busy, account, open,t,saveSettings } = useApp();
  const [draft, set] = useState({});
  const [dialog,ask]=useState("");
  const [channel,chooseChannel]=useState("Push");
  const close=()=>ask("");
  const base = data.alerts || {},
    values = { ...base, ...draft },
    dirty = Object.keys(draft).length > 0,
    enabled = masterEnabled(values);
  guard.current = dirty ? "dirty" : null;
  const unread=historyFor(data,account.uid).filter(x=>!x.read).length;
  const tableRow={...row,gap:5};
  return (
    <Body
      actions={dirty && (
        <Button tone="save" disabled={busy}
          onPress={async () => {
            if (await (saveSettings||save)((d) => { d.alerts = { ...d.alerts, ...draft }; }))
              set({});
          }}>
          Apply
        </Button>
      )}
    >
      <View style={{gap:10}}>{children}</View>
      <Card gap={3}>
        <View style={{...row,gap:4}}>
          <Label bold style={{...fill,fontSize:16}} numberOfLines={1}>Notifications</Label>
          <IconAction name={enabled?"bell":"muted"} label={enabled?"Disable notifications":"Enable notifications"}
            color={enabled?onGreen:"#777777"} disabled={busy}
            onPress={()=>ask("toggle")}/>
          <IconAction name="test" label="Test notification locally" disabled={busy||dirty||!enabled}
            onPress={()=>ask("test")}/>
          <IconAction name="history" label={"Notification history"+(unread?", "+unread+" unread":"")}
            disabled={busy||dirty} onPress={()=>ask("history")}/>
          <IconAction name="reset" label="Restore notification defaults" disabled={busy}
            onPress={()=>ask("reset")}/>
        </View>
        <View style={{...tableRow,borderTopWidth:1,borderColor:t.line,paddingTop:3}}>
          <View style={fill}/>
          {["Push","Email"].map(c=><Label key={c} bold style={{width:columnWidth,textAlign:"center",fontSize:12}}>{c}</Label>)}
        </View>
        {Object.entries(alertGroups).map(([key,[title,,kinds]])=>(
          <View key={key}>
            <Band soft>{title}</Band>
            {kinds.map(k=>(
              <View key={k} style={{...tableRow,borderBottomWidth:1,borderColor:t.line,minHeight:30}}>
                <Label style={{...fill,fontSize:13}}>{pushCategories[k]}</Label>
                {["push","email"].map(c=><Rocker key={c}
                  on={alertPreference(values,k,c)} disabled={busy||!enabled}
                  label={pushCategories[k]+" by "+c}
                  set={v=>set(old=>stageAlert(base,old,k,c,v))}/>)}
              </View>
            ))}
          </View>
        ))}
        <Label style={{fontSize:11}}>{!enabled?"Notifications disabled. ":""}Test history is stored on this device.</Label>
      </Card>
      {!!dialog&&<Popup close={close} title={dialog==="toggle"?(enabled?"Disable":"Enable")+" notifications":dialog==="test"?"Test notification":dialog==="reset"?"Restore defaults":"Notification History"}
        actions={dialog==="history"?<Button tone="soft" onPress={close}>Close</Button>:dialog==="test"?<><Button tone="soft" onPress={close}>Cancel</Button><Button tone="save" disabled={busy} onPress={async()=>{if(await save(d=>recordNotice(d,account.uid,{kind:"test",recipientUid:account.uid})))ask("history")}}>Run Local Test</Button></>:<><Button tone="soft" onPress={close}>Cancel</Button><Button tone="save" onPress={()=>{if(dialog==="toggle")set(old=>stageMaster(base,old,!enabled));else set(defaultChanges(base));close()}}>{dialog==="reset"?"Restore":enabled?"Disable":"Enable"}</Button></>}>
        {dialog==="history"?<Inbox popup close={close}/>:dialog==="test"?<>
          <Label>Preview a notification on this device. No push or email is sent.</Label>
          <Choices options={["Push","Email"]} value={channel} set={chooseChannel}/>
        </>:<Label>{dialog==="toggle"?"Your individual preferences will be preserved.":"Only app updates are enabled by default."} Choose Apply to save.</Label>}
      </Popup>}
    </Body>
  );
}
const types = {
  bug: "Bug Report",
  feature: "Feature Request",
  comment: "Comment",
  general: "General Feedback",
};
export function Feedback() {
  const { data, save, saveSettings, busy, guard, t, feedbackDelivery,open } = useApp();
  const [text, set] = useState(data.feedbackDraft || ""),
    [category, choose] = useState(types[data.feedbackType]?data.feedbackType:"general");
  const [menu, showMenu]=useState(false), [status, showStatus]=useState(""), [sending, sendBusy]=useState(false), [receipt,acknowledge]=useState(null);
  const finishing=React.useRef(false);
  const dirty = text !== (data.feedbackDraft || "") || category !== (data.feedbackType || "general");
  const valid=text.trim().length>=10&&text.length<=3000;
  guard.current = dirty||sending ? "dirty" : null;
  const change=(value)=>{set(value);showStatus("")};
  const persist=d=>{d.feedbackDraft=text;d.feedbackType=category;};
  React.useEffect(()=>{
    if(!receipt||busy||data.feedbackRequestId!==receipt.requestId||finishing.current)return;
    finishing.current=true;
    (async()=>{
      const note=receipt.status==="sent"?"Thank you! Your feedback was accepted for email delivery.":"Thank you! Your feedback was saved; email delivery could not be confirmed.";
      try{
        const cleared=await save(d=>{if(d.feedbackRequestId!==receipt.requestId)throw Error("Draft changed.");delete d.feedbackDraft;delete d.feedbackType;delete d.feedbackRequestId;});
        if(cleared){set("");choose("general");}
        showStatus(note+(cleared?"":" Your draft is still saved."));
      }finally{finishing.current=false;acknowledge(null);sendBusy(false);}
    })();
  },[receipt,busy,data.feedbackRequestId]);
  const send=async()=>{
    if(!feedbackDelivery||sending||busy||!valid)return;
    showMenu(false);sendBusy(true);showStatus("Sending your feedback…");
    try{
      // Keep the draft and a stable idempotency key before the request.
      const requestId=data.feedbackDraft===text&&data.feedbackType===category&&data.feedbackRequestId
        ?data.feedbackRequestId:Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
      if(!await save(d=>{persist(d);d.feedbackRequestId=requestId;}))throw Error("Draft could not be saved.");
      const result=await feedbackDelivery({category,message:text,requestId});
      if(!["sent","saved"].includes(result?.status))throw Error("Delivery was not confirmed.");
      acknowledge({requestId,status:result.status});
    }catch{showStatus("Feedback could not be confirmed. Your message has been kept; try again.");sendBusy(false);}
  };
  return <Body actions={<>
    {!!data.feedbackDraft&&<Button small tone="soft" disabled={busy||sending} onPress={()=>Alert.alert("Discard the saved draft?",undefined,[{text:"Cancel"},{text:"Discard",onPress:async()=>{if(await save(d=>{delete d.feedbackDraft;delete d.feedbackType;delete d.feedbackRequestId;})){set("");choose("general");showStatus("");}}}])}>Discard Draft</Button>}
    <Button small tone="save" disabled={busy||sending||!valid||(!feedbackDelivery&&!dirty)} onPress={()=>feedbackDelivery?send():(saveSettings||save)(d=>{persist(d);delete d.feedbackRequestId;})}>{feedbackDelivery?(sending?"Sending…":"Send Feedback"):"Save Draft"}</Button>
  </>}>
    <Card gap={7}>
      {!!feedbackDelivery&&<Button compact tone="soft" onPress={()=>open("Report An Issue",{issueContext:{page:"Feedback & Support"}})}>Report An Issue</Button>}
      <Label style={{fontSize:13,lineHeight:18}}>Help us improve The Thousandth Chapter. Send bug reports, feature requests, comments or general feedback directly to our developer.</Label>
      <View style={{gap:3}}>
        <Label bold style={{fontSize:13}}>Feedback Type</Label>
        <Pressable testID="feedback-type-selector" accessibilityRole="button" accessibilityLabel="Feedback Type" accessibilityState={{expanded:menu}} disabled={busy||sending} onPress={()=>showMenu(!menu)} style={{...row,minHeight:37,borderRadius:8,borderWidth:1,borderColor:t.border,backgroundColor:t.line,paddingHorizontal:10}}>
          <Label bold style={{...fill,fontSize:14}}>{types[category]}</Label><Label bold style={{fontSize:20}}>{menu?"⌃":"⌄"}</Label>
        </Pressable>
        {menu&&<View style={{borderWidth:1,borderColor:t.line,borderRadius:8,padding:3,gap:1}}>
          {Object.entries(types).map(([k,v])=><Pressable key={k} accessibilityRole="button" accessibilityState={{selected:k===category}} onPress={()=>{choose(k);showMenu(false);showStatus("")}} style={{...row,minHeight:35,paddingHorizontal:8,borderRadius:5,backgroundColor:k===category?t.line:"transparent"}}><Label style={{...fill,fontSize:13}} bold={k===category}>{v}</Label>{k===category&&<Label>✓</Label>}</Pressable>)}
        </View>}
      </View>
      <View style={{gap:3}}>
        <View style={row}><Label bold style={{...fill,fontSize:13}}>Your Message</Label><Label style={{fontSize:11}} color={text.length>0&&!valid?t.negative:t.ink}>{text.length.toLocaleString()} / 3,000</Label></View>
        <TextInput accessibilityLabel="Your Message" editable={!busy&&!sending} multiline maxLength={3000} value={text} onChangeText={change} placeholder="Tell us what happened or what you would like to see." placeholderTextColor={t.ink+"99"} style={{minHeight:126,padding:9,textAlignVertical:"top",fontSize:14,lineHeight:20,color:t.ink,backgroundColor:t.card,borderWidth:1,borderColor:t.border,borderRadius:8}}/>
        <Label style={{fontSize:11}}>10–3,000 characters. Do not include passwords or sensitive information.</Label>
      </View>
      {feedbackDelivery?<Label style={{fontSize:12,lineHeight:17}}>Your verified account email, app version and platform are included so we can respond and troubleshoot.</Label>:<Label style={{fontSize:12,lineHeight:17}}>Sending is currently unavailable. Save a draft to keep your message.</Label>}
      {Platform.OS==="ios"&&feedbackDelivery?.testFlight===true&&<Label style={{fontSize:12,lineHeight:17}}>TestFlight screenshot feedback: Open a screenshot preview, tap Done, and choose Share Beta Feedback. Avoid including sensitive information.</Label>}
      {!!status&&<Text accessibilityLiveRegion="polite" style={{fontSize:12,color:t.ink}}>{status}</Text>}
    </Card>
  </Body>;
}


