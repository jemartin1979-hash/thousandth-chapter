// Test-only entry copied over native/index.js by the isolated CI workflow.
// No account, personal data, auth client, upload, or production writes.
import {releaseNativeLaunch} from "../native/launchScreen";
import React,{useEffect,useState} from "react";
import {View,Text,Pressable} from "react-native";
import {registerRootComponent} from "expo";
const book={id:"synthetic-retained-8503012",title:"Retained image fixture",author:"Fixture",format:"Paperback",isbn:"",noISBN:true,cover:"https://covers.openlibrary.org/b/id/8503012-M.jpg"};
const data={books:[book],settings:{}};
class FixtureBoundary extends React.Component{
 state={error:null};
 static getDerivedStateFromError(error){return {error:String(error)};}
 componentDidCatch(error){console.error("TTC fixture render error",String(error));}
 render(){return this.state.error?<Text style={{color:"black"}}>Fixture render error: {this.state.error}</Text>:this.props.children;}
}
function Fixture(){
 const [parts,setParts]=useState(null),[enabled,setEnabled]=useState(false),[result,setResult]=useState("Starting fixture UI");
 // Commit the diagnostic shell first so an error while importing the real
 // UI module can be distinguished from a native launch/registration failure.
 useEffect(()=>{
   try{
     const ui=require("../native/ui");
     if(!ui.Cover||!ui.Context||!ui.colors)throw Error("Missing real Cover exports");
     setParts(ui);setResult("Not started");
   }catch(error){console.error("TTC fixture import error",String(error));setResult("Fixture import error: "+String(error));}
 },[]);
 return <View onLayout={releaseNativeLaunch} style={{flex:1,paddingTop:48,paddingHorizontal:24,gap:16,backgroundColor:"white"}}>
   <Text style={{color:"black",fontSize:20}}>TTC native cover runtime fixture</Text>
   {parts&&<Pressable accessibilityRole="button" accessibilityLabel="Enable cover loading" disabled={enabled}
     onPress={()=>{setResult("Waiting for native image");setEnabled(true)}} style={{padding:18,backgroundColor:"#ddd"}}><Text>Enable cover loading</Text></Pressable>}
   {parts&&<FixtureBoundary><parts.Context.Provider value={{data,account:{uid:"synthetic_fixture"},t:parts.colors(),deferCoverIO:!enabled}}>
     <parts.Cover book={book} width={180} onImageLoad={e=>{
       const {width,height}=e?.nativeEvent?.source||{};
       if(enabled&&Number.isFinite(width)&&Number.isFinite(height)&&width>1&&height>1){
         const message="Remote cover decoded "+width+"x"+height;
         console.log("TTC fixture "+message);setResult(message);
       }else if(enabled)setResult("Remote cover load lacked dimensions");
     }}/>
   </parts.Context.Provider></FixtureBoundary>}
   <Text style={{color:"black"}} accessibilityLabel={result}>{result}</Text>
 </View>;
}
registerRootComponent(Fixture);
