import React from "react";
import {View,Text} from "react-native";
import {cleanISBN,validISBN} from "./core";

// Auto/title-author search accepts arbitrary text: validate only a complete
// ISBN-shaped query. Dedicated ISBN mode can also flag a nonempty invalid
// query after editing, without interrupting partial typing.
export function isbnSearchStatus(value,{explicit=false,focused=true}={}){
  const raw=String(value??"").trim();
  if(!raw)return null;
  const shaped=/^[0-9Xx\s-]+$/.test(raw);
  const cleaned=shaped?cleanISBN(raw):"";
  if(shaped&&validISBN(cleaned))return {valid:true,text:"Valid ISBN-"+cleaned.length};
  if((shaped&&(cleaned.length===10||cleaned.length===13))||(explicit&&!focused))
    return {valid:false,text:"Invalid ISBN"};
  return null;
}
export function SearchISBNStatus({status,theme,style}){
  if(!status)return null;
  const color=status.valid?theme.positive:theme.negative;
  return <View testID="search-isbn-status" accessible accessibilityLabel={status.text}
    accessibilityLiveRegion="polite" pointerEvents="none"
    style={[{flexDirection:"row",alignItems:"center",justifyContent:"flex-end",gap:3,maxWidth:104,flexShrink:1},style]}>
    {!status.valid&&<Text numberOfLines={1} adjustsFontSizeToFit style={{fontSize:12,fontWeight:"700",color,flexShrink:1,textAlign:"right"}}>{status.text}</Text>}
    <Text style={{fontSize:16,fontWeight:"800",color}}>{status.valid?"✓":"✕"}</Text>
  </View>;
}
