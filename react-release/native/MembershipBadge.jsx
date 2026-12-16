import React from "react";
import {Text,View} from "react-native";
import {SvgXml} from "react-native-svg";
import {useApp} from "./ui";

// The same tier artwork and short labels are used in Profile, Admin,
// the guide and limited accounts. The diamond remains a distinct faceted gem.
const tiers={
 free:{badge:"Bronze",label:"Free",color:"#a36b49",edge:"#744527",light:"#e4b490"},
 monthly:{badge:"Silver",label:"Monthly",color:"#8c919c",edge:"#5d6674",light:"#dce2e8"},
 annual:{badge:"Gold",label:"Annual",color:"#b88b2b",edge:"#8b651a",light:"#f8db89"},
 lifetime:{badge:"Diamond",label:"Lifetime",color:"#42798f",edge:"#326b8b",light:"#e7f8ff"},
 premium:{badge:"Premium",label:"Premium",color:"#796397",edge:"#51446b",light:"#e1d6ef"},
 unknown:{badge:"Unknown",label:"Unknown",color:"#777777",edge:"#555555",light:"#dddddd"}
};
export const membershipStyle=tier=>tiers[tier]||tiers.unknown;
export function MembershipBadge({tier,name,compact=false,label}){
  const info=membershipStyle(tier),{badge,edge,color,light}=info;
  const shown=label||info.label;
  const {t}=useApp();
  const svg=tier==="lifetime"
    ? '<svg viewBox="0 0 24 22" fill="'+light+'" stroke="'+edge+'" stroke-width="1.4" stroke-linejoin="round"><path d="M5 2h14l4 7-11 12L1 9z"/><path d="M1 9h22M5 2l3 7 4 12 4-12 3-7M8 9l4-7 4 7" fill="none"/></svg>'
    : '<svg viewBox="0 0 24 22"><path d="M12 2l10 9-10 9L2 11z" fill="'+color+'" stroke="'+edge+'" stroke-width="1.2"/><path d="M12 2l10 9H2z" fill="'+light+'" opacity=".8"/></svg>';
  return <View testID="membership-badge" accessible accessibilityLabel={badge+" · "+(name||shown)} style={{alignItems:compact?"flex-start":"center",justifyContent:"center",gap:1,minWidth:compact?42:55,maxWidth:"100%",paddingHorizontal:compact?0:4,paddingVertical:2}}>
    <SvgXml width={23} height={21} xml={svg}/>
    <Text style={{color:t.ink,fontSize:11,fontWeight:"600",textAlign:compact?"left":"center"}}>{shown}</Text>
  </View>;
}
