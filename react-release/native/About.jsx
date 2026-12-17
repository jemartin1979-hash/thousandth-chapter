import React from "react";
import {Alert, Image, Linking, View} from "react-native";
import {Body, Button, Card, Label, fill, row, useApp} from "./ui";
import {releaseIdentity,releaseLabel} from "./releaseIdentity";
import story from "./aboutStory.json";
import icon from "./aboutIcon.json";

const website="https://thethousandthchapter.com";
const helpLinks=[["User Guide","/user-guide"],["How To Guides","/how-to"],["Screen Demonstrations","/guide-demos"],["Frequently Asked Questions","/faq"],["Contact & Support","/contact"]];
const legalLinks=[["Website Privacy Policy","/privacy"],["Website Terms Of Use","/terms"]];
const visit=path=>Linking.openURL(website+path).catch(()=>Alert.alert("Unable To Open Website","Check your connection and try again."));

export function About({showStory=false}){
  const {t,open}=useApp();
  const version=releaseLabel(releaseIdentity());
  const paragraph={fontSize:14,lineHeight:20};
  return <Body actions={<View style={{...row,...fill}}>
    <Label style={{...fill,fontSize:12}}>{version}</Label>
    <Button small tone="soft" onPress={()=>visit("")}>Visit Our Website</Button>
  </View>}>
    <Card gap={8}>
      <View style={{alignItems:"center",gap:5,paddingBottom:4}}>
        <Image accessibilityLabel="The Thousandth Chapter app icon" source={{uri:icon}} style={{width:76,height:76,borderRadius:17}} resizeMode="contain"/>
        <Label style={{fontSize:15,fontFamily:"serif",fontStyle:"italic",textAlign:"center"}}>{story[0].text}</Label>
      </View>
      {!showStory && <>
        <Label style={{textAlign:"center"}}>Developed and published by</Label>
        <Label big style={{textAlign:"center"}}>Salt Fork Digital LLC</Label>
        <Button tone="soft" onPress={()=>open("Manage",{section:"story",manageChild:true})}>Our Story</Button>
        <Label style={{textAlign:"center",fontSize:12}}>© {new Date().getFullYear()} Salt Fork Digital LLC. All rights reserved.</Label>
      </>}
      {showStory && story.slice(1).map(({kind,text},i)=>
        kind==="h4"?<Label key={i} big style={{fontSize:17,marginTop:i===0?0:3}}>{text}</Label>:
        kind==="blockquote"?<View key={i} style={{backgroundColor:t.paper,borderLeftWidth:3,borderLeftColor:t.gold,paddingVertical:8,paddingHorizontal:10,borderRadius:5}}>
          <Label style={{fontFamily:"serif",fontStyle:"italic",fontSize:16,lineHeight:22}}>{text}</Label>
        </View>:
        <Label key={i} style={kind==="tagline"?{...paragraph,fontFamily:"serif",fontStyle:"italic",fontWeight:"600",textAlign:"center"}:paragraph}>{text}</Label>
      )}
    </Card>
    {!showStory&&<>
      <View style={{gap:3}}>
        <Label bold color={t.accentInk} style={{fontSize:12,marginHorizontal:4,textTransform:"uppercase"}}>Help &amp; Documentation</Label>
        <Card gap={5} paddingVertical={5}>
          <Button tone="soft" onPress={()=>open("Manage",{section:"guide",manageChild:true})}>Icons &amp; Badges</Button>
          {helpLinks.map(([label,path])=><Button key={path} tone="soft" onPress={()=>visit(path)}>{label}</Button>)}
        </Card>
      </View>
      <View style={{gap:3}}>
        <Label bold color={t.accentInk} style={{fontSize:12,marginHorizontal:4,textTransform:"uppercase"}}>Legal &amp; Information</Label>
        <Card gap={5} paddingVertical={5}>
          {legalLinks.map(([label,path])=><Button key={path} tone="soft" onPress={()=>visit(path)}>{label}</Button>)}
        </Card>
      </View>
    </>}
  </Body>;
}
