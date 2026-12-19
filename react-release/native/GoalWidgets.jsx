import React from "react";
import {View,Pressable,Text,KeyboardAvoidingView,Platform,ScrollView,Alert} from "react-native";
import {SafeModal} from "./SafeModal";
import {Label,Button,useApp,row,fill} from "./ui";
import {targets,changeTarget,railPosition} from "./milestones";

export function GoalDialog({children,onClose,inputRef}){
 const {t}=useApp();
 return <SafeModal transparent visible onRequestClose={onClose} onShow={()=>inputRef?.current?.focus()}>
  <KeyboardAvoidingView behavior={Platform.OS==="ios"?"padding":"height"} style={{flex:1,backgroundColor:"#24163377",padding:16,justifyContent:"center"}}>
   <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,flexShrink:1,maxHeight:"100%",backgroundColor:t.card,borderRadius:14}} contentContainerStyle={{padding:14,gap:6}}>{children}</ScrollView>
  </KeyboardAvoidingView>
 </SafeModal>;
}
export function YearTitle({year,step,compact}){
 const {t}=useApp();
 const arrow=(n)=><Pressable accessibilityLabel={n<0?"Previous year":"Next year"} accessibilityRole="button" hitSlop={5} onPress={()=>step(n)} style={{width:compact?20:26,alignItems:"center"}}><Label bold style={{fontSize:21}}>{n<0?"‹":"›"}</Label></Pressable>;
 return <View style={{flexShrink:1,flexGrow:1,flexDirection:"row",alignItems:"center",flexWrap:"wrap"}}>
 <View style={{flexDirection:"row",alignItems:"center"}}>{arrow(-1)}<Label big style={{fontSize:compact?14:17}}>{year}</Label>{arrow(1)}</View>
 <Text adjustsFontSizeToFit numberOfLines={1} style={{fontWeight:"700",fontSize:compact?14:17,color:t.ink}}>Reading Challenge</Text></View>
}
export function Milestones({count,home,edit,expanded}){
 const {data:{settings:s},save,t,busy}=useApp();
 const goals=targets(s),dates=s.milestoneDates||{},next=goals.find(n=>n>count&&!dates[n]);
 const [all,show]=React.useState(false),[width,measure]=React.useState(0);
 const points=[0,...goals], fraction=railPosition(count,goals);
 const from=Math.max(0,Math.min(goals.length-10,(next?goals.indexOf(next):goals.length)-4));
 const shown=all?goals:goals.slice(from,from+10);
 return <>
 <View style={{...row,flexWrap:"wrap",gap:2,justifyContent:"space-between"}}>
 <Label bold style={{fontSize:13}}>{count} books owned</Label>
 {!!next&&<Label style={{fontSize:12}}>{next-count} to next milestone</Label>}
 </View>
 {goals.length?<View testID="milestone-track" onLayout={e=>measure(e.nativeEvent.layout.width)} style={{height:37,marginHorizontal:14}}>
  <View style={{position:"absolute",left:0,right:0,top:8,height:5,borderRadius:3,backgroundColor:t.line,overflow:"hidden"}}>
   <View style={{height:5,backgroundColor:t.gold,width:fraction*100+"%"}}/>
  </View>
  {points.map((n,i)=>{
   const pct=i/goals.length,done=n===0||dates[n]||n<=count;
   const labelWidth=Math.min(58,Math.max(14,width/(points.length||1)));
   return <React.Fragment key={n}><View style={{position:"absolute",left:pct*100+"%",top:4,marginLeft:-6,width:12,height:12,borderRadius:6,borderWidth:2,borderColor:t.accentFill,backgroundColor:done?t.accentFill:t.card}}/>
    <Text adjustsFontSizeToFit numberOfLines={1} style={{position:"absolute",left:pct*100+"%",marginLeft:-labelWidth/2,width:labelWidth,top:18,textAlign:"center",fontSize:10,fontWeight:"700",color:t.ink}}>{n}</Text></React.Fragment>;
  })}
 </View>:<Label>No milestones yet</Label>}
 {!home&&expanded&&<>
 {shown.map(n=><View key={n} style={{...row,paddingVertical:2,borderBottomWidth:1,borderColor:t.line}}>
 <Pressable style={fill} onPress={()=>edit(n)}><Label bold>{n} books</Label>
 <Label style={{fontSize:12}}>{dates[n]&&dates[n]!=="unknown"?"Reached "+dates[n]:dates[n]||n<=count?"Reached · date unknown":(next===n?"Next · ":"")+(n-count)+" remaining"}</Label></Pressable>
 <Button small disabled={busy} tone="soft" onPress={()=>edit(n)}>Edit</Button>
 <Button small disabled={busy} tone="soft" onPress={()=>Alert.alert("Remove "+n+" book milestone?", "Your books will stay in your library.",[{text:"Cancel"},{text:"Remove",onPress:()=>save(d=>changeTarget(d,n,null))}])}>Remove</Button>
 </View>)}
 {goals.length>10&&<Button small tone="soft" onPress={()=>show(!all)}>{all?"Show Less":"Show All"}</Button>}
 <Button small tone="soft" onPress={()=>edit(null)}>+ Add Milestone</Button></>}
 </>
}

export const segmentFill=(count,a,b)=>Math.min(100,Math.max(0,100*(count-a)/(b-a)));
