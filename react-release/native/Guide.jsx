import {StatusBadge,editionGold} from "./Symbols";
import {MembershipBadge} from "./MembershipBadge";
import React,{useState} from "react";
import {View,Pressable,TextInput,Text} from "react-native";
import Svg,{SvgXml,Path} from "react-native-svg";
import {Label,Card,useApp,row,fill} from "./ui";
import {BadgeGroups} from "./Badges";
import {Rating} from "./Rating";
import {badgeStyle} from "./rules";
import {Glyph} from "../port/camera/Controls";
import {NotificationGlyph,RockerSample} from "./Preferences";
import {ScoreRing,IssueCount} from "./HealthIndicators";
import guide from "./guide.json";

function Sample({example,name,small=false}){
  const {t}=useApp();
  const {svg,rating,badge,special,percent,audio,status,glyph,plan,camera,cameraGlyph,notification,rocker,score,issue,day,pace,goalEdit,zoom}=example;
  const size=small?20:24;
  if(svg)return <SvgXml xml={svg.replaceAll("currentColor",t.ink)} width={size} height={size}/>;
  if(rating)return <Rating value={rating} size={15}/>;
  if(badge){
    const style=badgeStyle(badge);
    return <BadgeGroups groups={[[{label:badge,description:percent==null?name:name+" · "+percent+"%",path:audio?badgeStyle("Audiobook").path:style.path,activity:percent!=null,percent,color:special?editionGold:style.color}]]}/>;
  }
  if(status)return <StatusBadge status={status}/>;
  if(plan)return <MembershipBadge tier={plan} name={glyph} compact/>;
  if(cameraGlyph)return <Glyph name={cameraGlyph} color={t.ink} size={size}/>;
  if(camera)return <View style={{width:32,height:32,borderRadius:16,backgroundColor:"#302c35",alignItems:"center",justifyContent:"center"}}>
    <Glyph name={camera} color={example.active?"#ffd478":"white"} size={20}/>
    {example.auto&&<Text style={{position:"absolute",right:4,bottom:2,color:"white",fontSize:8,fontWeight:"700"}}>A</Text>}
  </View>;
  if(example.selectedPage)return <View style={{width:32,height:32,borderRadius:16,backgroundColor:t.action,alignItems:"center",justifyContent:"center"}}><Label bold color={t.actionInk}>{example.selectedPage}</Label></View>;
  if(zoom)return <View style={{width:30,height:30,borderRadius:15,backgroundColor:"#fff",borderWidth:1,borderColor:t.line,alignItems:"center",justifyContent:"center"}}><Label bold color="#242126" style={{fontSize:12}}>2×</Label></View>;
  if(notification)return <NotificationGlyph name={notification} color={example.positive?"#246b48":t.ink} size={size}/>;
  if(rocker!==undefined)return <View style={{width:52}}><RockerSample on={rocker}/></View>;
  if(score!==undefined)return <ScoreRing score={score} size={small?24:43}/>;
  if(issue!==undefined)return <IssueCount count={issue} required={example.required}/>;
  if(day!==undefined)return <View style={{width:18,height:18,borderRadius:9,backgroundColor:day?"#338438":"transparent",borderColor:t.border,borderWidth:day?0:1,alignItems:"center",justifyContent:"center"}}><Label bold color={day?"white":t.ink} style={{fontSize:11,lineHeight:14,includeFontPadding:false}}>{day?"✓":"–"}</Label></View>;
  if(pace)return <Label bold color={pace==="Behind Pace"?t.negative:t.positive} style={{fontSize:12}}>{pace}</Label>;
  if(goalEdit)return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d="M4 16L17 3Q18 2 19 3L21 5Q22 6 21 7L8 20L2 22Z M14 6L18 10M4 16L8 20" stroke={t.ink} strokeWidth={1.8} strokeLinejoin="round" fill="none"/></Svg>;
  return <Label bold color={glyph==="✓"?t.positive:glyph==="✕"?t.negative:t.ink} style={{fontSize:19}}>{glyph}</Label>;
}
// Keep every sample in the same leading column within its section, including
// wide badges, ratings and multi-flame streaks. Derive widths from the
// unfiltered group so searching does not shift the label column.
function guideSampleWidth(items){
  const examples=items.map(x=>x[2]);
  if(examples.every(x=>x.plan))return 62;
  if(examples.some(x=>x.badge||x.plan||x.status||x.pace))return "44%";
  if(examples.some(x=>x.rating))return 90;
  if(examples.some(x=>x.rocker!==undefined||((x.glyph||"").length>3)))return 70;
  return 45;
}
export function Guide(){
  const {t}=useApp();
  const [text,search]=useState(""),[section,set]=useState("");
  const query=text.trim().toLowerCase();
  const results=guide.map(({title,icon,items})=>({title,icon,sampleWidth:guideSampleWidth(items),items:items.filter(([label,description,example])=>[title,label,description,example.glyph,example.badge,example.status,example.plan,example.pace].join(" ").toLowerCase().includes(query))})).filter(g=>g.items.length);
  return <>
    <View style={{...row,borderWidth:1,borderColor:t.border,backgroundColor:t.card,borderRadius:9,gap:5,paddingHorizontal:9,minHeight:38}}>
      <Glyph name="search" color={t.ink} size={18}/>
      <TextInput accessibilityLabel="Search Icons & Badges" value={text} placeholder="Search Icons & Badges" placeholderTextColor={t.ink+"99"} onChangeText={v=>{search(v);set("")}} style={{...fill,minHeight:38,color:t.ink,fontSize:14,paddingVertical:5}}/>
      {!!text&&<Pressable accessibilityRole="button" accessibilityLabel="Clear icon search" onPress={()=>{search("");set("")}} hitSlop={7}><Glyph name="close" color={t.ink} size={18}/></Pressable>}
    </View>
    {!results.length?<Label style={{fontSize:13}}>No matching icons or badges.</Label>:<Card gap={0}>
      {results.map(({title,icon,items,sampleWidth},i)=>{
        const expanded=section===title;
        return <View key={title} style={{borderTopWidth:i?1:0,borderColor:t.line}}>
          <Pressable testID="guide-section" accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}}
            onPress={()=>set(expanded?"":title)}
            style={{...row,minHeight:36,paddingHorizontal:4,paddingVertical:4,borderRadius:6,backgroundColor:expanded?t.action:"transparent"}}>
            <View testID="guide-heading-symbol" style={{width:26,alignItems:"flex-start"}}><Sample example={icon} name={title} small/></View>
            <Label bold style={{...fill,fontSize:14}}>{title}</Label>
            <Label style={{fontSize:11}}>{items.length}</Label>
            <Label bold style={{fontSize:17}}>{expanded?"⌃":"⌄"}</Label>
          </Pressable>
          {expanded&&items.map(([name,description,example])=>{
            return <View testID="guide-entry" key={name} style={{...row,minHeight:36,gap:7,paddingVertical:4,paddingHorizontal:4,borderTopWidth:1,borderColor:t.line}}>
              <View testID="guide-entry-symbol" style={{width:sampleWidth,maxWidth:"44%",flexShrink:0,alignItems:"flex-start",justifyContent:"center"}}><Sample name={name} example={example}/></View>
              <View testID="guide-entry-description" style={{...fill,gap:1}}>
                <Label bold style={{fontSize:13,lineHeight:17}}>{name}</Label>
                <Label style={{fontSize:12,lineHeight:16}}>{description}</Label>
              </View>
            </View>;
          })}
        </View>;
      })}
    </Card>}
  </>;
}
