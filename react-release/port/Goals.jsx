import React from "react";
import { Text, View, Pressable, Platform } from "react-native";
import { RankChart, RankedSection } from "./RankChart";
import { report, goalMetrics } from "./metrics";
const row = { flexDirection: "row", alignItems: "center", gap: 7 },
  spread = { ...row, justifyContent: "space-between" };
const fill = { flex: 1, minWidth: 0 };
function Label({ t, children, size = 14, bold, color, style }) {
  return (
    <Text
      style={[
        {
          fontSize: size,
          color: color || t.ink,
          fontWeight: bold ? "700" : "400",
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Panel({ t, title, children, action, gestures }) {
  return (
    <View
      {...gestures}
      style={{
        backgroundColor: t.card,
        borderWidth: 1,
        borderColor: t.line,
        borderRadius: 13,
        padding: 12,
        marginBottom: 9,
        gap: 10,
      }}
    >
      <View style={spread}>
        <Label t={t} size={17} bold style={fill}>
          {title}
        </Label>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Meter({
  t,
  n,
  target,
  year,
  action,
  home = false,
  compact = false,
}) {
  const { percent, remaining, pace } = goalMetrics(n, target, year);
  const color =
    pace === "Behind Pace"
      ? t.negative
      : ["On Pace", "Completed"].includes(pace)
        ? t.positive
        : t.ink;
  return (
    <View style={{ gap: 4, paddingTop: 0 }}>
      <View style={{...row,gap:4}}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{...fill,color:t.ink,fontWeight:"700",fontSize:compact?14:home?16:20}}>
          {target ? n.toLocaleString()+" / "+target.toLocaleString() : n+" completed · No goal recorded"}
        </Text>
        {!!pace&&<Text numberOfLines={1} adjustsFontSizeToFit style={{flex:1.25,minWidth:0,textAlign:"center",color,fontWeight:"700",fontSize:13}}>{pace}</Text>}
        {!!target&&<Text numberOfLines={1} adjustsFontSizeToFit style={{...fill,textAlign:"right",color:t.ink,fontWeight:"700",fontSize:14}}>{percent}%</Text>}
        {action}
      </View>
      {target > 0 ? (
        <>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{
              min: 0,
              max: 100,
              now: Math.min(100, percent),
              text: percent + "% Complete",
            }}
            style={{
              height: 7,
              borderRadius: 6,
              overflow: "hidden",
              backgroundColor: t.line,
            }}
          >
            <View
              style={{
                height: 7,
                borderRadius: 6,
                backgroundColor: t.gold,
                width: Math.min(100, percent) + "%",
              }}
            />
          </View>
          <View style={{ ...spread, flexWrap: "wrap" }}>
            <Label t={t} size={13}>
              {remaining.toLocaleString()} Remaining
            </Label>
          </View>
        </>
      ) : (
        <Label t={t}>
          {year < new Date().getFullYear()
            ? "Year Complete · No Goal Recorded"
            : "Set Your Reading Goal"}
        </Label>
      )}
    </View>
  );
}
export function GenreChart({t,ranked,scale="top",total}) {
 return <RankChart t={t} ranked={ranked} scale={scale} {...(scale==="total"?{scaleMax:total}:null)} empty="No completed books this year."/>;
}
export function MonthlyChart({t,months,start=0}){
 const max=Math.max(1,...months);
 return <View style={{...row,gap:3,alignItems:"flex-end",paddingTop:4}}>
  {months.map((n,i)=><View key={i} accessible accessibilityLabel={new Date(2020,i+start,1).toLocaleString("en",{month:"long"})+" "+n}
    style={{...fill,alignItems:"center",gap:3}}>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{fontSize:11,fontWeight:"700",color:t.ink}}>{n}</Text>
    <View testID="monthly-bar" style={{width:"75%",maxWidth:26,backgroundColor:t.gold,height:n===0?2:Math.max(4,n*54/max),borderRadius:3}}/>
    <Label t={t} size={11}>{"JFMAMJJASOND"[(i+start)%12]}</Label>
  </View>)}
 </View>;
}
export const sectionHeading=t=>({fontSize:17,fontWeight:"700",color:t.ink});
export function Reports({t,year,mark="",rows,genres,media,yearGestures,stepYear,joined=true,scale="top"}){
 const m=React.useMemo(()=>report(rows,genres,media),[rows,genres,media]);
 const missing=m.missing+m.missingDuration;
 const warning=m.missing&&m.missingDuration?missing+" Books Missing Page Count / Duration":m.missing?m.missing+" Book"+(m.missing===1?"":"s")+" Missing Page Count":m.missingDuration?m.missingDuration+" Audiobook"+(m.missingDuration===1?"":"s")+" Missing Duration":"";
 const section={borderTopWidth:1,borderColor:t.line,paddingTop:9,marginTop:5,gap:5};
 const arrow=n=><Pressable accessibilityRole="button" accessibilityLabel={n<0?"Previous statistics year":"Next statistics year"} hitSlop={6} onPress={()=>stepYear?.(n)} style={{minWidth:28,minHeight:28,alignItems:"center",justifyContent:"center"}}><Text style={{color:t.ink,fontSize:21}}>{n<0?"‹":"›"}</Text></Pressable>;
 return <View {...yearGestures} style={{backgroundColor:t.card,borderWidth:1,borderBottomWidth:joined?0:1,borderColor:t.line,borderTopLeftRadius:13,borderTopRightRadius:13,borderBottomLeftRadius:joined?0:13,borderBottomRightRadius:joined?0:13,padding:10,gap:6}}>
 <View style={spread}>{stepYear&&arrow(-1)}<Text numberOfLines={1} adjustsFontSizeToFit style={{...sectionHeading(t),...fill,textAlign:"center"}}>{year+" Year in Books"+mark}</Text>{stepYear&&arrow(1)}</View>
 <View style={{...row,gap:0,alignItems:"stretch"}}>
 {[[["Books","Completed"],m.completed],[["Pages","Read"],m.pages],[["Average","Pages"],m.average],[["Hours","Listened"],m.hours],[["Average","Hours"],m.averageHours]].map(([name,n],i)=>
 <View key={name.join(" ")} style={{...fill,alignItems:"stretch",paddingHorizontal:2,borderLeftWidth:i?1:0,borderColor:t.line}}>
  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={{textAlign:"center",fontWeight:"700",fontSize:20,color:t.ink}}>{n.toLocaleString()}</Text>
  {name.map(word=><Text key={word} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={{textAlign:"center",fontSize:11,fontWeight:"600",color:t.ink}}>{word}</Text>)}
 </View>)}
 </View>
 {!!warning&&<Text style={{textAlign:"center",fontStyle:"italic",color:t.negative,fontSize:12}}>{warning}</Text>}
 <View style={section}><RankedSection key={year} t={t} title="Top 10 Genres Read" expandedTitle="All Genres Read" ranked={m.ranked} scale={scale} total={m.completed} empty="No completed books this year."/></View>
 <View style={section}><Text style={sectionHeading(t)}>Monthly Reading</Text><MonthlyChart t={t} months={m.months}/></View>
 <View style={section}><Text style={sectionHeading(t)}>Completed Books</Text></View>
 </View>;
}
