import React,{useState} from "react";
import {Image,Platform,Text,View} from "react-native";

// The iOS preview must show the exact orientation-normalized JPEG that is
// decoded by the cropper, not depend only on the temporary file URI or its
// native image cache. Keep the file URI as a second, independent decoder path.
export function photoDisplaySources(image,platform=Platform.OS){
  if(!image?.uri)return [];
  const embedded=platform==="ios"&&typeof image.base64==="string"&&image.base64.startsWith("/9j/")
    ? "data:image/jpeg;base64,"+image.base64 : null;
  return [...new Set([embedded,image.uri].filter(Boolean))];
}
function ImageAttempt({image,style,...props}){
  const sources=photoDisplaySources(image);
  const [attempt,setAttempt]=useState(0);
  if(attempt>=sources.length)return <View pointerEvents="none" style={[style,{alignItems:"center",justifyContent:"center"}]}>
    <Text style={{color:"white",textAlign:"center",padding:6}}>Photo preview unavailable. View the original or retake the photo.</Text>
  </View>;
  return <Image {...props} key={attempt} pointerEvents="none" style={style}
    source={{uri:sources[attempt]}} resizeMode="contain" fadeDuration={0}
    onError={()=>setAttempt(previous=>previous===attempt?previous+1:previous)}/>;
}
export default function PhotoPreview(props){
  return <ImageAttempt key={props.image?.uri} {...props}/>;
}
