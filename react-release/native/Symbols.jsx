import React from "react";
import {Text,View} from "react-native";
import {SvgXml} from "react-native-svg";
import guide from "./guide.json";

const art = new Map(guide.flatMap(g=>g.items.filter(x=>x[2].svg).map(([name,,item])=>[name,item.svg])));
export function SymbolIcon({name,color,size=22}) {
  const svg=art.get(name);
  return svg ? <SvgXml xml={svg.replaceAll("currentColor",color)} width={size} height={size}/> : null;
}
export const editionGold="#ffe4a4";
export function StatusBadge({status,tone}) {
  const key=status.toLowerCase();
  const [backgroundColor,color]=(tone==="good"||!tone&&["connected","accepted","synced","returned","on loan"].includes(key))
    ? ["#e4f4e8","#146334"]
    : (tone==="bad"||!tone&&["declined","disconnected","expired","revoked","cancelled"].includes(key))
    ? ["#fce7e5","#a02028"] : ["#f0e7d7","#4b4031"];
  return <Text style={{backgroundColor,color,borderRadius:12,
    fontSize:10,fontWeight:"600",paddingHorizontal:6,paddingVertical:2,alignSelf:"flex-start",maxWidth:"100%"}}>{status[0].toUpperCase()+status.slice(1)}</Text>;
}

