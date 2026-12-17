import React, {useEffect,useRef,useState} from "react";
import {AppState,Modal,Pressable,ScrollView,StatusBar,Text,View,useWindowDimensions} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {useChristmasMusic} from "./christmasMusic";
import {christmasGreetingKey,claimChristmasGreeting,untilNextLocalDay} from "./christmasRules";

const evergreen="#15372d",gold="#e7ca8c",ivory="#fff5df";
const books=[
  [52,14,"#ad4952","#e6ad8a","#722d39"],
  [82,17,"#597e5b","#d7ba7f","#365a3c"],
  [112,16,"#8a3441","#d3ad73","#54262e","✦"],
  [141,18,"#bc9151","#e8c990","#876632"],
  [171,18,"#345f4e","#8cb298","#234339","✧   ✧   ✧"],
  [201,19,"#a8464a","#d8a37a","#683032"]
];
function BookTree(){
  return <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={{alignItems:"center",gap:3,marginVertical:5}}>
    <Text style={{fontSize:37,lineHeight:39,color:gold}}>★</Text>
    {books.map(([width,height,color,border,spine,text],i)=>
      <View key={i} style={{width,height,backgroundColor:color,borderColor:border,borderWidth:1,borderRadius:3,overflow:"hidden",alignItems:"center",justifyContent:"center"}}>
        <View style={{position:"absolute",top:0,bottom:0,[i%2?"right":"left"]:0,width:10,backgroundColor:spine}}/>
        {!!text&&<Text style={{color:gold,fontSize:11,lineHeight:13}}>{text}</Text>}
      </View>
    )}
    <View style={{width:33,height:14,backgroundColor:"#916840",borderBottomLeftRadius:3,borderBottomRightRadius:3}}/>
  </View>
}

export function ChristmasCard({dismiss,signedIn,font}){
  const {width,height}=useWindowDimensions();
  const short=height<620;
  const music=useChristmasMusic();
  const close=()=>{music.stop();dismiss()};
  return <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={close}>
    <SafeAreaView style={{flex:1,backgroundColor:evergreen}}>
      <StatusBar barStyle="light-content" backgroundColor={evergreen}/>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{flexGrow:1,justifyContent:"center",alignItems:"center",padding:16}}>
        <View accessibilityViewIsModal style={{width:"100%",maxWidth:430,borderWidth:1,borderColor:"#bfa16d",borderRadius:18,
          paddingHorizontal:14,paddingVertical:short?18:26,alignItems:"center",justifyContent:"center",gap:7,backgroundColor:"#1b4134"}}>
          <View style={{position:"absolute",left:14,top:12}}><Text style={{fontSize:22,color:gold}}>✧</Text></View>
          <View style={{position:"absolute",right:14,top:12}}><Text style={{fontSize:22,color:gold}}>✧</Text></View>
          <Text style={{fontFamily:"serif",fontSize:13,letterSpacing:3,color:gold}}>DECEMBER 25</Text>
          <BookTree/>
          <Text accessibilityRole="header" style={{textAlign:"center",color:"#f3d99c",fontFamily:font?"GreatVibes":"serif",fontStyle:font?"normal":"italic",
            fontSize:Math.min(short?46:58,width*.155),lineHeight:Math.min(short?53:62,width*.17)}}>{"Merry\nChristmas"}</Text>
          <Text style={{fontFamily:"serif",fontSize:14,fontStyle:"italic",color:"#eee0c0"}}>from</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.65} style={{maxWidth:"100%",fontFamily:font?"GreatVibes":"serif",fontStyle:font?"normal":"italic",
            fontSize:Math.min(32,width*.085),color:ivory,textAlign:"center"}}>The Thousandth Chapter</Text>
          <View style={{width:82,height:1,backgroundColor:"#b49356",marginVertical:5}}/>
          <Text style={{fontFamily:"serif",color:"#e6d8b9",textAlign:"center",fontSize:14,lineHeight:20,maxWidth:258}}>Wishing you a holiday filled with warmth, joy, and wonderful stories.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={music.playing?"Mute Christmas Music":"Play Christmas Music"} onPress={music.toggle}
            style={({pressed})=>({minHeight:44,justifyContent:"center",alignItems:"center",paddingHorizontal:14,opacity:pressed?.7:1})}>
            <Text style={{color:gold,fontSize:13,fontWeight:"600"}}>{music.playing?"♪  Mute Music":"♪  Play Silent Night"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={signedIn?"Continue to My Library":"Continue"} onPress={close}
            style={({pressed})=>({marginTop:12,backgroundColor:gold,borderRadius:24,minHeight:44,paddingHorizontal:24,justifyContent:"center",alignItems:"center",opacity:pressed?.8:1})}>
            <Text style={{fontWeight:"700",color:evergreen,fontSize:14}}>{signedIn?"Continue to My Library":"Continue"}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  </Modal>
}
export default function ChristmasGreeting({ready,signedIn,font,storage=AsyncStorage}){
  const [visible,show]=useState(false);
  const checked=useRef(null);
  useEffect(()=>{
    if(!ready)return;
    let live=true,timer;
    function check(){
      if(!live)return;
      clearTimeout(timer);
      const date=new Date(),key=christmasGreetingKey(date);
      // Only consult local storage on December 25, once per mounted app/year.
      if(!key)show(false);
      else if(checked.current!==key){
        checked.current=key;
        claimChristmasGreeting(storage,date).then(claimed=>{
          if(live&&claimed&&christmasGreetingKey()===key)show(true);
        });
      }
      timer=setTimeout(check,untilNextLocalDay(date));
    }
    check();
    const sub=AppState.addEventListener("change",s=>{if(s==="active")check()});
    return ()=>{live=false;clearTimeout(timer);sub?.remove()};
  },[ready,storage]);
  return visible&&ready?<ChristmasCard dismiss={()=>show(false)} signedIn={signedIn} font={font}/>:null;
}
