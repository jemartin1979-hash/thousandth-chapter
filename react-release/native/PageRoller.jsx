import React from "react";
import {View,Text,TextInput} from "react-native";
import {pagePercent} from "./pageRollerMath";
export function PageNumberInput({value,total,set,editable=true,theme}){
 const percent=pagePercent(value,total);
 return <View style={{gap:5}}>
  <Text style={{color:theme.ink,fontWeight:"700"}}>Current Page</Text>
  <View style={{flexDirection:"row",gap:10,alignItems:"center"}}>
   <TextInput accessibilityLabel="Current Page" value={String(value??"")} editable={editable}
    keyboardType="number-pad" inputMode="numeric" selectTextOnFocus returnKeyType="done"
    style={{flex:1,color:theme.ink,borderColor:theme.border||theme.line,borderWidth:1,borderRadius:8,minHeight:44,paddingHorizontal:10}}
    onChangeText={x=>{if(editable&&/^\d*$/.test(x)&&Number.isSafeInteger(Number(x)))set(x)}}/>
   {Number(total)>0&&<Text style={{color:theme.ink}}>of {total}{percent===null?"":" · "+percent+"%"}</Text>}
  </View>
 </View>;
}
