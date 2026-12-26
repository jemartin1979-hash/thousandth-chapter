import React from "react";
import {View,Pressable} from "react-native";
import {Label,row,useApp} from "./ui";
import {libraryPageLinks} from "./rules";

// One visual treatment for local lists and incrementally loaded search results.
// Unknown remote totals never imply that the remaining pages are already loaded.
export function LibraryPagination({id="pagination",page=1,pages=1,start=0,end=0,total=0,loaded=false,hasMore=false,disabled=false,onChange}){
 const {t}=useApp();
 const button=(label,value,selected,blocked)=> <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected:!!selected,disabled:!!blocked}} disabled={blocked} onPress={()=>onChange(value)} style={{width:32,height:32,borderRadius:16,alignItems:"center",justifyContent:"center",backgroundColor:selected?t.action:"transparent",opacity:blocked?.3:1}}><Label color={selected?t.actionInk:t.ink} bold={selected}>{label==="Previous Page"?"‹":label==="Next Page"?"›":label}</Label></Pressable>;
 return <View testID={id} style={{backgroundColor:t.paper,paddingVertical:3,borderBottomWidth:1,borderColor:t.line,flexShrink:0}}>
  <View style={{...row,gap:2,justifyContent:"center"}}>
   {button("Previous Page",page-1,false,disabled||page<=1)}
   {libraryPageLinks(page,pages).map((n,i)=>n?button(String(n),n,n===page,disabled):<Label key={"gap"+i}>…</Label>)}
   {button("Next Page",page+1,false,disabled||(!hasMore&&page>=pages))}
  </View>
  <Label style={{textAlign:"center",fontSize:12}}>Showing {start}–{end} Of {total}{loaded||hasMore?" Loaded":""} Books</Label>
 </View>;
}
