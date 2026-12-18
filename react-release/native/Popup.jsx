import React from "react";
import { Modal, View, Pressable, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { Label, useApp, useBackOverlay, ActionBar } from "./ui";

export function Popup({ visible=true, close, title, children, top=false, dismissAnywhere=false, actions, keyboard=false }) {
  const {t}=useApp();
  useBackOverlay(visible,close);
  if(!visible)return null;
  return <Modal transparent visible onRequestClose={close} animationType="fade">
    <KeyboardAvoidingView enabled={keyboard} behavior={Platform.OS==="ios"?"padding":"height"} style={{flex:1,backgroundColor:"#0005",paddingHorizontal:14,paddingTop:top?72:14,paddingBottom:14,justifyContent:top?"flex-start":"center"}}>
      <Pressable accessibilityLabel="Dismiss popup" onPress={close} style={{position:"absolute",top:0,bottom:0,left:0,right:0}}/>
      <View style={{flexShrink:1,maxHeight:"87%",backgroundColor:t.card,borderRadius:13,borderWidth:1,borderColor:t.line,elevation:6,overflow:"hidden"}}>
        {!!title&&(dismissAnywhere?<Pressable onPress={close} style={{paddingHorizontal:12,paddingTop:10,paddingBottom:5}}><Label big style={{textAlign:"left",alignSelf:"stretch"}}>{title}</Label></Pressable>:<View style={{paddingHorizontal:12,paddingTop:10,paddingBottom:5}}><Label big style={{textAlign:"left",alignSelf:"stretch"}}>{title}</Label></View>)}
        <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{padding:12,gap:7}}>
          {dismissAnywhere?<Pressable onPress={close} accessibilityLabel="Dismiss subscription details" style={{gap:5}}>{children}</Pressable>:children}
        </ScrollView>
        {!!actions&&<ActionBar>{actions}</ActionBar>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function PopupChoice({ label, options, value, choose, close }) {
  const {t}=useApp();
  return <Popup title={label} close={close} top>
    {options.map(o=><Pressable key={o.id} accessibilityRole="button" accessibilityState={{selected:o.id===(value||"")}} style={{paddingVertical:10,paddingHorizontal:8,borderRadius:7,backgroundColor:o.id===(value||"")?t.action:"transparent"}} onPress={()=>{choose(o.id);close()}}>
      <Label bold={o.id===(value||"")} style={{textAlign:"left",alignSelf:"stretch"}}>{o.name}{o.id===(value||"")?"  ✓":""}</Label>
    </Pressable>)}
  </Popup>;
}
