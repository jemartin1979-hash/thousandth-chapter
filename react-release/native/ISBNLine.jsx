import React, {useState} from "react";
import {View,Text,TextInput,Platform,Pressable,Keyboard} from "react-native";
import {Glyph} from "../port/camera/Controls";
import {cleanISBN} from "../port/core";
import {asinStatus} from "../port/asin";
import {checkedISBN} from "./model";
import {useApp,row,fill,Label} from "./ui";

export function ISBNField({title,...props}) {
  return <View style={{gap:4}}><Label bold>{title}</Label>
    <ISBNLine label={title} {...props}/>
  </View>;
}

export function ISBNLine(props) {
  return <IdentifierLine {...props} label={props.label || "ISBN"} kind="isbn"/>;
}

export function ASINLine(props) {
  return <IdentifierLine {...props} label={props.label || "ASIN"} kind="asin"/>;
}

function IdentifierLine({kind,value,set,label,automatic=false,boxed=false,compact=false,detail=false,scanAction,scanDisabled=false,...input}) {
  const {t}=useApp();
  const [focused,focus]=useState(false);
  const raw=String(value??"");
  const isbnValid=kind==="isbn" && checkedISBN(raw);
  const isbnText=isbnValid ? "Valid ISBN-"+cleanISBN(raw).length
    : raw.trim() && !automatic && !focused ? "Invalid ISBN" : "";
  const result=kind==="asin"?asinStatus(raw,{focused}):{valid:isbnValid,text:isbnText,accessibilityLabel:isbnText};
  const {valid,text:status,accessibilityLabel}=result;
  const color=valid?t.positive:t.negative;
  const canScan=kind==="isbn" && !!set && typeof scanAction==="function";
  // All ISBN displays use the same check-only success state, with a
  // right-aligned value and leading validation icon. Editable fields keep
  // their full-width target; invalid ISBNs retain their explanatory error.
  const isbnLine=kind==="isbn",readOnlyISBN=isbnLine&&!set;
  const digits={...fill,minWidth:0,color:t.ink,fontSize:detail?13:compact?14:raw.length>14?14:16,fontVariant:["tabular-nums"],...(detail?{textAlign:"right",flexShrink:1}:null),...(isbnLine?{textAlign:"right"}:null),...(readOnlyISBN?{flex:0,flexShrink:1}:null)};
  const statusView=!!status&&(
    <View testID={kind+"-status"} accessible accessibilityLabel={accessibilityLabel} accessibilityLiveRegion="polite"
      pointerEvents="none" style={{...row,gap:3,marginLeft:isbnLine?0:detail?3:"auto",maxWidth:detail?"54%":"42%",flexShrink:0}}>
      {!(isbnLine&&valid)&&<Text numberOfLines={1} adjustsFontSizeToFit
        style={{flexShrink:1,textAlign:"right",fontSize:12,fontWeight:"700",color}}>
        {status}
      </Text>}
      <Text testID={kind+"-mark"} style={{color,fontWeight:"800",fontSize:17}}>{valid?"✓":"✕"}</Text>
    </View>
  );
  return (
    <View testID={kind+"-line"} style={{...row,gap:4,...(detail?{flex:1,width:"100%",minWidth:0,justifyContent:"flex-end"}:null),...(readOnlyISBN?{justifyContent:"flex-end"}:null),...(set||boxed?{
      borderWidth:1,borderColor:focused?(t.accentInk||t.ink):t.border,borderRadius:8,
      backgroundColor:set?t.paper:t.card,paddingHorizontal:8,paddingRight:canScan?0:8,minHeight:canScan?44:compact?34:44
    }:{})}}>
      {isbnLine&&statusView}
      {set ? <TextInput {...input} accessibilityLabel={label} value={raw} onChangeText={set}
        placeholderTextColor={t.ink+"99"} autoCapitalize={automatic?"sentences":"characters"} autoCorrect={false} multiline={false}
        onFocus={()=>focus(true)} onBlur={()=>focus(false)}
        underlineColorAndroid="transparent" style={{...digits,minHeight:compact?32:42,padding:0,backgroundColor:"transparent",borderWidth:0,...(Platform.OS==="web"?{outlineStyle:"none"}:null)}}/>
        : <Text numberOfLines={1} adjustsFontSizeToFit style={digits}>{raw}</Text>}
      {!isbnLine&&statusView}
      {canScan&&<Pressable accessibilityRole="button" accessibilityLabel="Scan ISBN" accessibilityState={{disabled:scanDisabled}} disabled={scanDisabled} onPress={()=>{Keyboard?.dismiss?.();scanAction()}} style={{width:44,minHeight:44,flexShrink:0,alignItems:"center",justifyContent:"center",opacity:scanDisabled?.5:1}}><Glyph name="scan" color={t.accentInk||t.ink}/></Pressable>}
    </View>
  );
}
