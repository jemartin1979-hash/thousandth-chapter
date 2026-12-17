import React from "react";
import {Alert, Image, Linking, Pressable, View} from "react-native";
import {Body, Button, Card, Label, fill, row, useApp} from "./ui";
import {releaseIdentity,releaseLabel} from "./releaseIdentity";
import story from "./aboutStory.json";
import icon from "./aboutIcon.json";

const website="https://thethousandthchapter.com";
const helpLinks=[["User Guide","/user-guide"],["How To Guides","/how-to"],["Screen Demonstrations","/guide-demos"],["Frequently Asked Questions","/faq"],["Contact & Support","/contact"]];
const legalLinks=[["Website Privacy Policy","/privacy"],["Website Terms Of Use","/terms"]];
const visit=path=>Linking.openURL(website+path).catch(()=>Alert.alert("Unable To Open Website","Check your connection and try again."));

function AboutRow({label,press,first=false}){
  const {t}=useApp();
  return <Pressable testID="about-menu-row" accessibilityRole="button" accessibilityLabel={label} onPress={press}
    style={({pressed})=>({...row,minHeight:44,paddingVertical:4,borderTopWidth:first?0:1,borderColor:t.line,opacity:pressed?.65:1})}>
    <Label bold style={{...fill,fontSize:14}}>{label}</Label>
    <View accessible={false} importantForAccessibility="no-hide-descendants" testID="about-row-chevron"
      style={{width:16,flexShrink:0,alignItems:"center",justifyContent:"center"}}>
      <Label bold color={t.accentInk} style={{fontSize:21}}>›</Label>
    </View>
  </Pressable>;
}

export function About({showStory=false}){
  const {t,open}=useApp();
  const version=releaseLabel(releaseIdentity());
  const paragraph={fontSize:14,lineHeight:20};
  return <Body actions={<View style={{...row,...fill}}>
    <Label style={{...fill,fontSize:12}}>{version}</Label>
    <Button small tone="soft" onPress={()=>visit("")}>Visit Our Website</Button>
  </View>}>
    <Card gap={showStory?8:5} paddingVertical={showStory?undefined:8}>
      <View style={{alignItems:"center",gap:4,paddingBottom:2}}>
        <Image accessibilityLabel="The Thousandth Chapter app icon" source={{uri:icon}} style={{width:76,height:76,borderRadius:17}} resizeMode="contain"/>
        <Label style={{fontSize:15,fontFamily:"serif",fontStyle:"italic",textAlign:"center"}}>{story[0].text}</Label>
      </View>
      {!showStory && <>
        <Label style={{textAlign:"center"}}>Developed and published by</Label>
        <Label big style={{textAlign:"center"}}>Salt Fork Digital LLC</Label>
        <View testID="about-story-action" style={{alignSelf:"center",width:"36%",minWidth:112,maxWidth:240}}>
          <Button tone="soft" onPress={()=>open("Manage",{section:"story",manageChild:true})}>Our Story</Button>
        </View>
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
        <Card gap={0} paddingVertical={3}>
          <AboutRow first label="Icons & Badges" press={()=>open("Manage",{section:"guide",manageChild:true})}/>
          {helpLinks.map(([label,path])=><AboutRow key={path} label={label} press={()=>visit(path)}/>)}
        </Card>
      </View>
      <View style={{gap:3}}>
        <Label bold color={t.accentInk} style={{fontSize:12,marginHorizontal:4,textTransform:"uppercase"}}>Legal &amp; Information</Label>
        <Card gap={0} paddingVertical={3}>
          {legalLinks.map(([label,path],i)=><AboutRow key={path} first={i===0} label={label} press={()=>visit(path)}/>)}
        </Card>
      </View>
    </>}
  </Body>;
}
