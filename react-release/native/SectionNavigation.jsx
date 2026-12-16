import React from "react";
import {View,Pressable,ScrollView} from "react-native";
import {useApp,Label,row,fill} from "./ui";

// One navigation surface for a parent page and its current child. The menu
// itself is rendered inside the content bounds, never over the banner/nav.
export function SectionSelector({prefix,parent,selected,label,expanded,toggle,back}){
 const {t}=useApp();
 return <View testID={prefix+"-selector-row"} style={{...row,marginHorizontal:9}}>
  <Pressable testID={prefix+"-hierarchical-selector"} accessibilityRole="button" accessibilityLabel={label}
    accessibilityValue={{text:selected||parent}} accessibilityHint={selected?parent+" section. Opens navigation.":"Opens navigation."}
    accessibilityState={{expanded:!!expanded}} onPress={toggle}
    style={{...row,...fill,marginVertical:4,minHeight:selected?44:39,paddingVertical:selected?5:0,paddingHorizontal:10,borderRadius:9,backgroundColor:t.action,borderWidth:1,borderColor:t.border}}>
    <View style={{...fill,gap:0}}>
     {selected&&<Label color={t.ink} style={{fontSize:12}}>{parent}</Label>}
     <Label bold color={t.ink} numberOfLines={2} style={{fontSize:selected?16:17}}>{selected||parent}</Label>
    </View>
    <Label bold color={t.ink} style={{fontSize:23}}>{expanded?"⌃":"⌄"}</Label>
  </Pressable>
  {!!back&&<Pressable accessibilityRole="button" onPress={back} style={{padding:5}}><Label bold style={{fontSize:12}}>‹ Back</Label></Pressable>}
 </View>;
}
export function SectionDropdown({prefix,label,close,level,children}){
 const {t}=useApp();
 return <View testID={prefix+"-dropdown-overlay"} style={{position:"absolute",top:0,left:0,right:0,bottom:0,zIndex:20,overflow:"hidden",paddingHorizontal:9,paddingBottom:5,justifyContent:"flex-start"}}>
   <Pressable accessibilityRole="button" accessibilityLabel={"Dismiss "+label} onPress={close} style={{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"#0002"}}/>
   <View testID={prefix+"-dropdown-panel"} accessibilityViewIsModal style={{maxHeight:"100%",flexShrink:1,backgroundColor:t.card,borderColor:t.border,borderWidth:1,borderRadius:9,elevation:5,overflow:"hidden"}}>
    <ScrollView key={level} testID={prefix+"-dropdown-scroll"} keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{flexGrow:0,flexShrink:1}} contentContainerStyle={{padding:4}}>
      {children}
    </ScrollView>
   </View>
 </View>;
}
export function sectionOptionStyle(t,selected){
 return {...row,minHeight:35,paddingVertical:5,paddingHorizontal:9,borderRadius:5,backgroundColor:selected?t.action:"transparent"};
}
