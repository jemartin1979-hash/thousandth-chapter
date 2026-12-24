// Test-only entry, copied over native/index.js by the isolated CI workflow.
// Never loaded by the real app entry or published. No account, local user
// data, auth client, upload, catalog lookup, or production write.
import React,{useState} from "react";
import {View,Text,Pressable} from "react-native";
import {registerRootComponent} from "expo";
import {Cover,Context,colors} from "../native/ui";
const book={id:"synthetic-retained-8503012",title:"Retained image fixture",author:"Fixture",format:"Paperback",isbn:"",noISBN:true,cover:"https://covers.openlibrary.org/b/id/8503012-M.jpg"};
const data={books:[book],settings:{}};
function Fixture(){
 const [enabled,setEnabled]=useState(false),[result,setResult]=useState("Not started");
 return <Context.Provider value={{data,account:{uid:"synthetic_fixture"},t:colors(),deferCoverIO:!enabled}}>
   <View style={{flex:1,paddingTop:48,paddingHorizontal:24,gap:16,backgroundColor:"white"}}>
     <Text style={{color:"black",fontSize:20}}>TTC native cover runtime fixture</Text>
     <Pressable accessibilityRole="button" accessibilityLabel="Enable cover loading" onPress={()=>{setResult("Waiting for native image");setEnabled(true)}} style={{padding:18,backgroundColor:"#ddd"}}><Text>Enable cover loading</Text></Pressable>
     <Cover book={book} width={180} onImageLoad={e=>{
       const {width,height}=e?.nativeEvent?.source||{};
       if(width>1&&height>1)setResult("Remote cover decoded");
       else setResult("Remote cover load lacked dimensions");
     }}/>
     <Text accessibilityLabel={result}>{result}</Text>
   </View>
 </Context.Provider>;
}
registerRootComponent(Fixture);
