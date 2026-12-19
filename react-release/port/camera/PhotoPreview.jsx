import React,{useState} from "react";
import {Image,Platform,Text,View} from "react-native";

// The iOS preview must show the exact orientation-normalized JPEG that is
// decoded by the cropper, not depend only on the temporary file URI or its
// native image cache. Keep the file URI as a second, independent decoder path.
export function photoDisplaySources(image,platform=Platform.OS){
  if(!image?.uri)return [];
  const embedded=platform==="ios"&&typeof image.base64==="string"&&image.base64.startsWith("/9j/")
    ? "data:image/jpeg;base64,"+image.base64 : null;
  // Real iPhone testing proved the camera original renders correctly even
  // when the normalization pipeline’s preview does not. Prefer it for a
  // captured source; the cropper still uses the normalized geometry/pixels.
  return [...new Set([platform==="ios"?image.displayUri:null,embedded,image.uri].filter(Boolean))];
}
// iOS can finish decoding a thumbnail from the first tiny layout even
// after the Image has grown. Refuse a visibly undersized decode on the
// measured crop surface, while allowing truly low-resolution originals.
export function cropDecodeTooSmall(source,frame,image){
 if(!frame||![source?.width,source?.height,frame.width,frame.height,image.width,image.height].every(n=>Number.isFinite(n)&&n>0))return false;
 const [actualShort,actualLong]=[source.width,source.height].sort((a,b)=>a-b);
 const [frameShort,frameLong]=[frame.width,frame.height].sort((a,b)=>a-b);
 const [photoShort,photoLong]=[image.width,image.height].sort((a,b)=>a-b);
 return actualShort<Math.min(frameShort,photoShort)*.5||actualLong<Math.min(frameLong,photoLong)*.5;
}
function ImageAttempt({image,style,freshCrop,...props}){
  const sources=photoDisplaySources(image);
  const [attempt,setAttempt]=useState(0);
  const [layout,setLayout]=useState({width:0,height:0});
  if(attempt>=sources.length)return <View pointerEvents="none" style={[style,{alignItems:"center",justifyContent:"center"}]}>
    <Text style={{color:"white",textAlign:"center",padding:6}}>Photo preview unavailable. View the original or retake the photo.</Text>
  </View>;
  const uri=sources[attempt],turn=uri===image.displayUri?(image.displayTurn||0):0;
  const failed=()=>setAttempt(previous=>previous===attempt?previous+1:previous);
  const source={uri,...(freshCrop&&Platform.OS==="ios"&&uri.startsWith("file:")?{cache:"reload"}:{})};
  const loaded=e=>{
    if(freshCrop&&Platform.OS==="ios"&&cropDecodeTooSmall(e.nativeEvent?.source,freshCrop,image)){failed();return;}
    props.onLoad?.(e);
  };
  if(turn){
    const w=typeof style?.width==="number"?style.width:layout.width,h=typeof style?.height==="number"?style.height:layout.height;
    return <View pointerEvents="none" style={[style,{overflow:"hidden",alignItems:"center",justifyContent:"center"}]} onLayout={e=>setLayout(e.nativeEvent.layout)}>
      {!!w&&!!h&&<Image {...props} key={attempt} pointerEvents="none"
        style={{width:turn%180?h:w,height:turn%180?w:h,flexShrink:0,transform:[{rotate:turn+"deg"}]}}
        source={source} resizeMode="contain" fadeDuration={0} onLoad={loaded} onError={failed}/>}
    </View>;
  }
  return <Image {...props} key={attempt} pointerEvents="none" style={style}
    source={source} resizeMode="contain" fadeDuration={0} onLoad={loaded} onError={failed}/>;

}
export default function PhotoPreview(props){
  const frame=props.freshCrop;
  // A changed crop viewport gets a new native Image, not a resized
  // instance still holding the previous loader's thumbnail.
  return <ImageAttempt key={[props.image?.uri,props.image?.displayUri,props.image?.displayTurn,frame&&Math.round(frame.width),frame&&Math.round(frame.height)].join(":")} {...props}/>;
}
