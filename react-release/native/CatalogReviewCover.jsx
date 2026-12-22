import {allowedCover,visibleCover} from "./providerPolicy";
import React,{useEffect,useState} from "react";
import {View,Image,Pressable,useWindowDimensions} from "react-native";
import {Label,Button,useApp} from "./ui";
import {Popup} from "./Popup";
import {lookupReviewCovers,matchingReviewCover} from "./catalogReviewCovers";
export function useReviewCovers(items,enabled){
 const [result,setResult]=useState(null);
 useEffect(()=>{
  if(!enabled||!items?.length)return;
  let current=true;
  lookupReviewCovers(items.map(x=>x.record)).then(references=>{if(current)setResult({items,references})});
  return()=>{current=false};
 },[items,enabled]);
 return enabled&&result&&result.items===items?result.references:null;
}
export function CatalogReviewCover({record,references,disabled=false,approve}){
 const {t}=useApp(),{width:windowWidth,height:windowHeight}=useWindowDimensions();
 const cover=matchingReviewCover(record,references),uri=cover?.thumbnail||"";
 const [failed,setFailed]=useState(""),[preview,setPreview]=useState(""),[largeFailed,setLargeFailed]=useState(""),[largeLoaded,setLargeLoaded]=useState("");
 const visible=visibleCover(uri);
 const [,refresh]=React.useReducer(n=>n+1,0);
 useEffect(()=>{
  if(!uri||visible)return;
  let alive=true;allowedCover(uri).then(ok=>{if(ok&&alive)refresh()});
  return ()=>{alive=false};
 },[uri,visible]);
 const show=!!uri&&failed!==uri&&visibleCover(uri);
 const style={width:62,height:91,borderRadius:6,borderWidth:1,borderColor:t.line,backgroundColor:t.paper,alignItems:"center",justifyContent:"center",overflow:"hidden"};
 const title=record?.title||"Book";
 const placeholder=references?"No matching public cover":"Checking cover…";
 const previewWidth=Math.max(80,Math.min(300,windowWidth-72,Math.max(100,windowHeight-260)/1.46));
 return <View style={{width:62,flexShrink:0,gap:2}}>
  {show?<Pressable testID="catalog-review-cover" style={style} accessibilityRole="button" accessibilityLabel={"Enlarge public cover for "+title} disabled={disabled} onPress={()=>{setLargeLoaded("");setLargeFailed("");setPreview(uri)}}>
   <Image accessibilityLabel={"Public reference cover for "+title} source={{uri,cache:"force-cache"}} resizeMode="contain" style={{width:"100%",height:"100%"}} fadeDuration={0} onError={()=>setFailed(uri)}/>
  </Pressable>:<View testID="catalog-review-cover-missing" style={{...style,padding:3}}>
   <Label style={{fontSize:10,textAlign:"center"}}>{placeholder}</Label>
  </View>}
  {show&&<Label style={{fontSize:9,textAlign:"center"}}>Public reference</Label>}
  {show&&preview===uri&&<Popup title="Public Reference Cover" close={()=>setPreview("")} actions={<><Button small tone="soft" onPress={()=>setPreview("")}>Close</Button>{approve&&<Button small tone="save" disabled={disabled||largeLoaded!==cover.large||largeFailed===cover.large} onPress={()=>{setPreview("");approve({source:"openlibrary",url:cover.large})}}>Approve Cover & Verify</Button>}</>}>
   <Label bold>{title}</Label>
   {largeFailed===cover.large?<Label>No larger cover available.</Label>:<Image testID="catalog-review-enlarged-cover" accessibilityLabel={"Enlarged public reference cover for "+title} source={{uri:cover.large,cache:"force-cache"}} resizeMode="contain" style={{width:previewWidth,height:previewWidth*1.46,alignSelf:"center"}} onLoad={()=>setLargeLoaded(cover.large)} onError={()=>setLargeFailed(cover.large)}/>}
   <Label style={{fontSize:12}}>Open Library reference; not a submitted photo or verification of the edition.</Label>
  </Popup>}
 </View>;
}
