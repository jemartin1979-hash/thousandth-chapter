import React from "react";
import {Image, Linking, Platform, View} from "react-native";
import {Body, Button, Card, Label, fill, row, useApp} from "./ui";
import {expo} from "../app.json";
import story from "./aboutStory.json";
import icon from "./aboutIcon.json";

export function About(){
  const {t}=useApp();
  const build=Platform.OS==="ios"?expo.ios.buildNumber:expo.android.versionCode;
  const version="Version "+expo.version+" · Build "+String(build).padStart(3,"0");
  const paragraph={fontSize:14,lineHeight:20};
  return <Body actions={<View style={{...row,...fill}}>
    <Label style={{...fill,fontSize:12}}>{version}</Label>
    <Button small tone="soft" onPress={()=>Linking.openURL("https://thethousandthchapter.com")}>Visit Our Website</Button>
  </View>}>
    <Card gap={8}>
      <View style={{alignItems:"center",gap:5,paddingBottom:4}}>
        <Image accessibilityLabel="The Thousandth Chapter app icon" source={{uri:icon}} style={{width:76,height:76,borderRadius:17}} resizeMode="contain"/>
        <Label style={{fontSize:15,fontFamily:"serif",fontStyle:"italic",textAlign:"center"}}>{story[0].text}</Label>
      </View>
      {story.slice(1).map(({kind,text},i)=>
        kind==="h4"?<Label key={i} big style={{fontSize:17,marginTop:i===0?0:3}}>{text}</Label>:
        kind==="blockquote"?<View key={i} style={{backgroundColor:t.paper,borderLeftWidth:3,borderLeftColor:t.gold,paddingVertical:8,paddingHorizontal:10,borderRadius:5}}>
          <Label style={{fontFamily:"serif",fontStyle:"italic",fontSize:16,lineHeight:22}}>{text}</Label>
        </View>:
        <Label key={i} style={kind==="tagline"?{...paragraph,fontFamily:"serif",fontStyle:"italic",fontWeight:"600",textAlign:"center"}:paragraph}>{text}</Label>
      )}
    </Card>
  </Body>;
}
