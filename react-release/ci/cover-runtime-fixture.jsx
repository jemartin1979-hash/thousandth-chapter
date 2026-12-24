// Test-only entry copied over native/index.js by the isolated CI workflow.
// No account, personal data, auth client, upload, or production writes.
import {releaseNativeLaunch} from "../native/launchScreen";
import React,{useEffect,useState} from "react";
import {View,Text,Pressable} from "react-native";
import {registerRootComponent} from "expo";
const book={id:"synthetic-retained-8503012",title:"Retained image fixture",author:"Fixture",format:"Paperback",isbn:"",noISBN:true,cover:"https://covers.openlibrary.org/b/id/8503012-M.jpg"};
const data={books:[book],settings:{}};
// Observe the real read-only policy request without changing its URL, signal,
// body, response, status, cache behavior or authorization. No fabricated flags.
const liveFetch=global.fetch;
const endpoint="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders";
let probed=false;
function safeHeaders(response){
 return Object.fromEntries(["server","via","content-type","content-length","date","cache-control"].map(name=>[name,response.headers?.get(name)]));
}
async function diagnoseTransports(){
 if(probed)return;probed=true;
 // Diagnostics cannot update the application policy cache or image source.
 // Two read-only anonymous GETs are attempted only after the real request
 // failed. They do not grant permission or pass the native cover gate.
 for(const [name,transport] of [["RN explicit GET",(...args)=>liveFetch.apply(global,args)],["Expo native fetch",(...args)=>require("expo/fetch").fetch(...args)]]){
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000),start=Date.now();
   try{
     const r=await transport(endpoint,{method:"GET",credentials:"omit",headers:{Accept:"application/json"},signal:ctl.signal});
     console.warn("TTC fixture transport "+name+" HTTP "+r.status+" after "+(Date.now()-start)+"ms headers="+JSON.stringify(safeHeaders(r)));
     const t=await r.text();
     if(r.ok){
       const b=JSON.parse(t);
       console.warn("TTC fixture transport "+name+" policy "+JSON.stringify({revision:b?.revision,direct:b?.flags?.openLibraryCoverDisplay,legacy:b?.flags?.openArt}));
     }else console.warn("TTC fixture transport "+name+" error body length="+t.length);
   }catch(error){console.warn("TTC fixture transport "+name+" error "+String(error));}
   finally{clearTimeout(timer);}
 }
}
global.fetch=async (...args)=>{
 const policyRequest=String(args[0]).endsWith("/ttcBookProviders");
 if(!policyRequest)return liveFetch.apply(global,args);
 const start=Date.now();
 console.warn("TTC fixture policy request started");
 try{
   const response=await liveFetch.apply(global,args);
   console.warn("TTC fixture policy HTTP "+response.status+" after "+(Date.now()-start)+"ms headers="+JSON.stringify(safeHeaders(response)));
   if(!response.ok)setTimeout(diagnoseTransports,8000);
   try{
     const copy=response.clone();
     copy.json().then(body=>{
       const required=["finna","dnb","poland","wikidata","catalog","google","open","crossref","googleArt","openArt","publisherArt","otherArt","enrich"];
       console.warn("TTC fixture policy payload "+JSON.stringify({revision:body?.revision,openLibraryCoverDisplay:body?.flags?.openLibraryCoverDisplay,openArt:body?.flags?.openArt,invalidFlags:required.filter(k=>typeof body?.flags?.[k]!=="boolean")}));
     }).catch(error=>console.warn("TTC fixture policy JSON diagnostic "+String(error)));
   }catch(error){console.warn("TTC fixture policy clone diagnostic "+String(error));}
   return response;
 }catch(error){console.warn("TTC fixture policy request failed after "+(Date.now()-start)+"ms: "+String(error));setTimeout(diagnoseTransports,8000);throw error;}
};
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
 useEffect(()=>{
   if(!enabled)return;
   const refs=require("../native/openLibraryCovers");
   const policy=require("../native/providerPolicy");
   const url=refs.displayCoverReference(book,data);
   console.warn("TTC fixture normalized retained cover "+url+" direct="+policy.directOpenLibrary(url));
   const observe=()=>{
     const flags=policy.currentProviderPolicy();
     const state=flags?"direct="+String(flags.openLibraryCoverDisplay)+" legacy="+String(flags.openArt)+" visible="+String(policy.coverAllowed(policy.coverKey(url),url,flags)):"pending or expired";
     console.warn("TTC fixture evaluated policy "+state);
   };
   const unsubscribe=policy.subscribeProviderPolicy(observe);
   observe();
   return unsubscribe;
 },[enabled]);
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
