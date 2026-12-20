import {Platform} from "react-native";
import {ImageManipulator,SaveFormat} from "expo-image-manipulator";
import {File,Paths} from "expo-file-system";
import {toByteArray} from "base64-js";
import {localCoverPhoto} from "./catalogCoverWire";
function remove(uri){if(uri?.startsWith("file:"))try{new File(uri).delete()}catch{}}
export async function prepareCatalogCover(cover){
 if(!localCoverPhoto(cover))throw Error("Choose a saved front-cover photo.");
 let staged,context,raw,resized,output;
 try{
  let uri=cover;
  if(Platform.OS!=="web"){
   const ext=cover.startsWith("data:image/png")?"png":cover.startsWith("data:image/webp")?"webp":"jpg";
   const f=new File(Paths.cache,"ttc-catalog-cover-"+Date.now()+"-"+Math.random().toString(36).slice(2)+"."+ext);
   f.create();staged=f.uri;f.write(toByteArray(cover.split(",")[1]));uri=staged;
  }
  context=ImageManipulator.manipulate(uri);raw=await context.renderAsync();
  const axis=raw.width>raw.height?"width":"height";
  if(raw[axis]>600){context.resize({[axis]:600});resized=await context.renderAsync()}
  const image=resized||raw;
  if(image.width<32||image.height<32||image.width>640||image.height>640)throw Error("Cover image is too small or invalid.");
  for(const compress of [.82,.7,.58,.46]){
   output=await image.saveAsync({format:SaveFormat.JPEG,base64:true,compress});
   if(output.base64&&output.base64.length<=90668)return "data:image/jpeg;base64,"+output.base64;
   remove(output.uri);output=null;
  }
  throw Error("Cover image could not be reduced for submission.");
 }finally{remove(output?.uri);remove(staged);resized?.release();raw?.release();context?.release();}
}
