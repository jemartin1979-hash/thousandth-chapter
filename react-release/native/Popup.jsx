import React,{createContext,useContext} from "react";
import { Modal, View, Pressable, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { Label, useApp, useBackOverlay, ActionBar } from "./ui";
import {useHeaderClearance} from "./headerBounds";
import {KeyboardAwareScroll} from "./KeyboardAwareScroll";

const PopupContext=createContext(false);

export function Popup({ visible=true, close, title, children, top=false, dismissAnywhere=false, actions, keyboard=false }) {
  const {t}=useApp();
  const header=useHeaderClearance();
  useBackOverlay(visible,close);
  if(!visible)return null;
  return <Modal transparent visible onRequestClose={close} animationType="fade">
    <KeyboardAvoidingView enabled behavior={Platform.OS==="ios"?"padding":"height"} style={{flex:1}}>
      <View pointerEvents="none" testID="popup-header-clearance" style={{height:header,flexShrink:0}}/>
      <View style={{flex:1,minHeight:0,backgroundColor:"#0005",paddingHorizontal:14,paddingTop:8,paddingBottom:14,justifyContent:top?"flex-start":"center"}}>
      <Pressable accessibilityLabel="Dismiss popup" onPress={close} style={{position:"absolute",top:0,bottom:0,left:0,right:0}}/>
      <View style={{flexShrink:1,maxHeight:"100%",backgroundColor:t.card,borderRadius:13,borderWidth:1,borderColor:t.line,elevation:6,overflow:"hidden"}}>
        {!!title&&(dismissAnywhere?<Pressable onPress={close} style={{paddingHorizontal:12,paddingTop:10,paddingBottom:5}}><Label big style={{textAlign:"left",alignSelf:"stretch"}}>{title}</Label></Pressable>:<View style={{paddingHorizontal:12,paddingTop:10,paddingBottom:5}}><Label big style={{textAlign:"left",alignSelf:"stretch"}}>{title}</Label></View>)}
        <KeyboardAwareScroll style={{flexGrow:0,flexShrink:1}} keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{padding:12,gap:7}}>
          <PopupContext.Provider value={true}>{dismissAnywhere?<Pressable onPress={close} accessibilityLabel="Dismiss subscription details" style={{gap:5}}>{children}</Pressable>:children}</PopupContext.Provider>
        </KeyboardAwareScroll>
        {!!actions&&<ActionBar>{actions}</ActionBar>}
      </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function PopupChoice({ label, options, value, choose, close }) {
  const {t}=useApp();
  const nested=useContext(PopupContext);
  // A dropdown in an existing sheet stays in its scroll area. Presenting a
  // second native Modal over it can fail on iOS and obscure its context.
  const rows=options.map(o=><Pressable key={o.id} testID={"popup-option-"+o.id} accessibilityRole="button" accessibilityState={{selected:o.id===(value||"")}} style={{paddingVertical:10,paddingHorizontal:8,borderRadius:7,backgroundColor:o.id===(value||"")?t.action:"transparent"}} onPress={()=>{choose(o.id);close()}}>
      <Label bold={o.id===(value||"")} style={{textAlign:"left",alignSelf:"stretch"}}>{o.name}{o.id===(value||"")?"  ✓":""}</Label>
    </Pressable>);
  if(nested)return <View style={{borderWidth:1,borderColor:t.border,borderRadius:8,padding:5,gap:2}}>
    {rows}<Pressable onPress={close} accessibilityLabel={"Close "+label+" options"} style={{padding:8,alignItems:"center"}}><Label bold>Cancel</Label></Pressable>
  </View>;
  return <Popup title={label} close={close} top>{rows}</Popup>;
}
