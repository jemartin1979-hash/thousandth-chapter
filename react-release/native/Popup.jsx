import React,{createContext,useContext,useState} from "react";
import { View, Pressable, KeyboardAvoidingView, Platform, useWindowDimensions } from "react-native";
import {SafeModal} from "./SafeModal";
import { Label, useApp, useBackOverlay, ActionBar } from "./ui";
import {useHeaderClearance} from "./headerBounds";
import {KeyboardAwareScroll} from "./KeyboardAwareScroll";

const PopupContext=createContext(false);

export function Popup({ visible=true, close, title, children, top=false, dismissAnywhere=false, actions, actionAlignment="center", keyboard=false, onShow, calendar=false, fixedContent, scrollKey, header:customHeader }) {
  const {t}=useApp();
  const header=useHeaderClearance();
  const [height,setHeight]=useState(null);
  const {height:windowHeight}=useWindowDimensions();
  const available=height??windowHeight;
  // On a short window or with the keyboard open, give the sheet priority.
  const clearance=calendar?0:Math.min(header,Math.max(0,available-200));
  useBackOverlay(visible,close);
  if(!visible)return null;
  return <SafeModal transparent visible onRequestClose={close} onShow={onShow} animationType="fade">
    <KeyboardAvoidingView enabled behavior={Platform.OS==="ios"?"padding":"height"} testID="popup-available-window" onLayout={e=>setHeight(e.nativeEvent.layout.height)} style={{flex:1,minHeight:0}}>
      <View pointerEvents="none" testID="popup-header-clearance" style={{height:clearance,flexShrink:0}}/>
      <View style={{flex:1,minHeight:0,backgroundColor:calendar?"#0009":"#0005",paddingHorizontal:14,paddingTop:8,paddingBottom:14,justifyContent:top?"flex-start":"center"}}>
      <Pressable accessibilityLabel="Dismiss popup" onPress={close} style={{position:"absolute",top:0,bottom:0,left:0,right:0}}/>
      <View testID="popup-panel" style={{flexShrink:1,minHeight:0,maxHeight:"100%",backgroundColor:t.card,borderRadius:13,borderWidth:1,borderColor:t.line,elevation:6,overflow:"hidden",...(calendar?{width:"100%",maxWidth:340,alignSelf:"center"}:null)}}>
        {customHeader||<View testID="popup-fixed-header" style={{flexShrink:0,flexDirection:"row",alignItems:"center",paddingLeft:12,paddingRight:6,paddingTop:4,paddingBottom:3}}>
          <View style={{flex:1,minWidth:0}}>{!!title&&<Label big style={{textAlign:"left",alignSelf:"stretch"}}>{title}</Label>}</View>
          <Pressable testID="popup-close" accessibilityRole="button" accessibilityLabel="Close popup" onPress={close}
            style={{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"}}>
            <Label bold style={{fontSize:24}}>×</Label>
          </Pressable>
        </View>}
        {fixedContent}
        <KeyboardAwareScroll key={scrollKey} testID="popup-scroll" style={{flexGrow:0,flexShrink:1,minHeight:0}} keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{padding:12,gap:7}}>
          <PopupContext.Provider value={true}>{dismissAnywhere?<Pressable onPress={close} accessibilityLabel="Dismiss subscription details" style={{gap:5}}>{children}</Pressable>:children}</PopupContext.Provider>
        </KeyboardAwareScroll>
        {!!actions&&<ActionBar justifyContent={actionAlignment}>{actions}</ActionBar>}
      </View>
      </View>
    </KeyboardAvoidingView>
  </SafeModal>;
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

