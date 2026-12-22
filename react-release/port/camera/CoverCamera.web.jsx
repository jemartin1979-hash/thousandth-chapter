import React,{useEffect,useState,useRef} from "react";
import {View,Text,Pressable,Image} from "react-native";
import FreeformEditor from "./FreeformEditor";
import {load,crop,saveCopy,freeformCrop,rotatePreview,redetectCover} from "./photo";
import {fullPhotoFrame} from "./geometry";
import {withCover} from "./draft";
const button=(label,click,accent,disabled=false)=><Pressable accessibilityRole="button" onPress={click} disabled={disabled} style={{backgroundColor:accent,borderRadius:13,minHeight:26,justifyContent:"center",paddingHorizontal:9,paddingVertical:3,opacity:disabled?.5:1}}><Text style={{color:"white",fontWeight:"600",fontSize:13,lineHeight:16}}>{label}</Text></Pressable>;
export default function CoverCamera({onApply,onClose,source,detectEdges=true,startInCrop=false,accent="#6e538e"}){
 const [image,setImage]=useState(null),[bounds,setBounds]=useState([0,0,1,1]),[busy,wait]=useState(false),[error,message]=useState(""),[editingCrop,editCrop]=useState(detectEdges||startInCrop);
 const original=useRef(null);
 const [freeform,setFreeform]=useState(false),[points,setPoints]=useState(fullPhotoFrame()),[preview,setPreview]=useState(null);
 async function permittedPhoto(uri,turn,detect){
  if(/^https?:/i.test(uri)&&!await require("../../native/providerPolicy").allowedCover(uri))throw Error("Online covers are paused.");
  return load(uri,turn,detect);
 }
 async function open(uri){original.current=uri;wait(true);message("");try{const photo=await permittedPhoto(uri,0,detectEdges);setImage(photo);setFreeform(false);setPreview(null);let p=photo.points||fullPhotoFrame();setBounds([Math.min(...p.map(x=>x.x)),Math.min(...p.map(x=>x.y)),Math.max(...p.map(x=>x.x)),Math.max(...p.map(x=>x.y))]);}catch{message("Unable to open this photo.")}finally{wait(false)}}
 useEffect(()=>{if(source)open(source)},[source]);
 async function select(e){const f=e.target.files?.[0];if(!f)return;const reader=new FileReader();reader.onload=()=>open(reader.result);reader.readAsDataURL(f)}
 async function save(){wait(true);message("");try{
   if(preview){await onApply(await saveCopy(preview));return;}
   if(!editingCrop){await onApply(await saveCopy(image));return;}
   const [l,t,r,b]=bounds;
   setPreview(freeform?await freeformCrop(image,points):await crop(image,[{x:l,y:t},{x:r,y:t},{x:r,y:b},{x:l,y:b}],false,detectEdges?3:0));
 }catch{message("Unable to save this photo. Try another image.")}finally{wait(false)}}
 async function rotate(){wait(true);message("");try{
   if(preview){setPreview(await rotatePreview(preview));return;}
   const [l,t,r,b]=bounds;
   const next=await permittedPhoto(original.current,(image.turn+90)%360,detectEdges);
   setImage(next);setBounds([1-b,l,1-t,r]);setPoints(points.map(p=>({x:1-p.y,y:p.x})));
 }catch{message("Unable to rotate this photo. Try again.")}finally{wait(false)}}
 return <View style={{flex:1,padding:12,gap:8,backgroundColor:"#19171c"}}>
  {preview?<Image source={{uri:preview.uri}} resizeMode="contain" style={{flex:1,minHeight:180}}/>:image&&freeform?<FreeformEditor image={image} points={points} change={setPoints} accent={accent} disabled={busy}/>:image?<View style={{flex:1,minHeight:180,alignItems:"center",justifyContent:"center"}}><div style={{position:"relative",maxWidth:"100%",maxHeight:"65vh",aspectRatio:image.width/image.height,width:"min(100%, 440px)"}}><img src={image.uri} alt={detectEdges?"Cover preview":"Full photo preview"} style={{width:"100%",height:"100%",objectFit:"contain"}}/>{editingCrop&&<div style={{position:"absolute",border:"2px solid #ffd478",left:bounds[0]*100+"%",top:bounds[1]*100+"%",width:(bounds[2]-bounds[0])*100+"%",height:(bounds[3]-bounds[1])*100+"%",pointerEvents:"none"}}/>}</div></View>:<Text style={{color:"white"}}>Choose a photo or use your device camera.</Text>}
  <input type="file" accept="image/*" onChange={select} style={{color:"white",maxWidth:"100%"}}/>
  {image&&editingCrop&&!freeform&&!preview&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,color:"white",fontSize:12}}>{["Left","Top","Right","Bottom"].map((label,i)=><label key={label}>{label}<input type="range" aria-label={label} min={i<2?0:bounds[i-2]+.05} max={i<2?bounds[i+2]-.05:1} step=".01" value={bounds[i]} onChange={e=>setBounds(old=>old.map((v,j)=>i===j?Number(e.target.value):v))} style={{width:"100%"}}/></label>)}</div>}
  {image&&detectEdges&&editingCrop&&!preview&&button(freeform?"Switch to Standard Crop":"Freeform Crop (Angled / Irregular)",()=>{if(!freeform){const [l,t,r,b]=bounds;setPoints([{x:l,y:t},{x:r,y:t},{x:r,y:b},{x:l,y:b}])}setFreeform(!freeform)},accent,busy)}
  {image&&button("Rotate 90°",rotate,accent,busy)}
  {image&&detectEdges&&editingCrop&&!freeform&&!preview&&button("Auto Detect",async()=>{wait(true);try{const result=await redetectCover(image);const p=result.points;setBounds([Math.min(...p.map(x=>x.x)),Math.min(...p.map(x=>x.y)),Math.max(...p.map(x=>x.x)),Math.max(...p.map(x=>x.y))]);if(!result.detected)message("No reliable outline found. Adjust the full photo manually.");}catch{message("Could not detect cover edges.");}finally{wait(false)}},accent,busy)}
  {image&&editingCrop&&!preview&&button("Reset Outline",()=>{setBounds([0,0,1,1]);setPoints(fullPhotoFrame())},accent,busy)}
  {preview&&button("Adjust Crop",()=>setPreview(null),accent,busy)}
  {!!error&&<Text style={{color:"#ffabab"}}>{error}</Text>}
  <View style={{flexDirection:"row",justifyContent:"center",gap:8}}>{button("Cancel",onClose,accent)}{image&&!editingCrop&&button("Adjust Crop",()=>editCrop(true),accent,busy)}{image&&button(busy?"Working…":preview?"Use Photo":freeform?"Preview Cutout":editingCrop?"Use Crop":"Use Photo",save,accent,busy)}</View>
 </View>
}
export function BookCoverEditor({setDraft,onClose,signature=false,...props}){return <CoverCamera {...props} detectEdges={!signature} onClose={onClose} onApply={data=>{setDraft(current=>signature?{...current,signaturePhoto:data}:withCover(current,data));onClose()}}/>}
