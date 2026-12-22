import React from "react";
import {Popup} from "./Popup";
const terms=[
 [
  "Using TTC",
  "Salt Fork Digital LLC operates The Thousandth Chapter (TTC) app and website. Use TTC lawfully. Do not interfere with the service or try to access another person’s account or library without permission. Beta features and search results may change. Applying does not guarantee access."
 ],
 [
  "Your Books And Images",
  "You are responsible for having the rights, permission or other lawful basis needed for each use of content you upload or share. This includes cover photos, scans, screenshots and images from your gallery. Owning a book or finding an image online does not by itself give you copyright in the artwork."
 ],
 [
  "Storage And Sharing",
  "You keep your rights in your content. You authorize Salt Fork Digital LLC to store, resize, display and sync it as needed to provide the features you use, including sharing you choose. Saving a cover to your library does not authorize us to publish it in the shared TTC catalog. User cover submissions to that catalog are paused."
 ],
 [
  "Copyright Reports",
  "If you believe content on TTC infringes your copyright, email support@thethousandthchapter.com. Identify the work and the material in question, tell us where to find it, and include your contact information. You can use the same address to dispute a removal. Do not send passwords or unrelated library records."
 ],
 [
  "How We Respond",
  "We may restrict access to or remove infringing content and may suspend or terminate accounts for repeated infringement. If you believe we made a mistake, contact us so we can review it."
 ],
 [
  "Pricing And Store Terms",
  "Paid checkout is unavailable during the closed beta. These terms do not change applicable store terms or refund policies."
 ],
 [
  "Brand And Content",
  "The Thousandth Chapter branding and original content belong to their respective rights holders. Third-party names, marks and artwork belong to their owners."
 ]
];
import {Alert, Image, Linking, Pressable, View} from "react-native";
import {Body, Button, Card, Label, fill, row, useApp} from "./ui";
import {releaseIdentity,releaseLabel} from "./releaseIdentity";
import story from "./aboutStory.json";
import icon from "./aboutIcon.json";

const website="https://thethousandthchapter.com";
const helpLinks=[["User Guide","/user-guide"],["How To Guides","/how-to"],["Screen Demonstrations","/guide-demos"],["Frequently Asked Questions","/faq"],["Contact & Support","/contact"]];
const legalLinks=[["Website Privacy Policy","/privacy"],["App & Website Terms Of Use","/terms"]];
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
  const [showTerms,show]=React.useState(false);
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
          {legalLinks.map(([label,path],i)=><AboutRow key={path} first={i===0} label={label} press={()=>path==="/terms"?show(true):visit(path)}/>)}
        </Card>
      </View>
      {showTerms&&<Popup title="Terms Of Use" close={()=>show(false)} actions={<><Button small tone="soft" onPress={()=>visit("/terms")}>View Online</Button><Button small onPress={()=>show(false)}>Close</Button></>}>
        <Label>Updated December 22, 2026</Label>
        {terms.map(([heading,body])=><View key={heading} style={{gap:4}}><Label bold>{heading}</Label><Label style={paragraph}>{body}</Label></View>)}
      </Popup>}
    </>}
  </Body>;
}
