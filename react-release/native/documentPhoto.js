import {manipulateAsync,SaveFormat} from "expo-image-manipulator";
import {File} from "expo-file-system";
import {insuranceAttachmentValid,insurancePhotoTargetLength} from "./records";

export async function documentPhoto(name,data,compress=manipulateAsync) {
  const photo={name:(name||"document-photo").replace(/\.[^.]+$/,"").slice(0,140)+".jpg",
    mime:"image/jpeg",data};
  if(data.length<=insurancePhotoTargetLength && insuranceAttachmentValid(photo))return photo;
  let width;
  for(let n=0;n<5;n++){
    // Camera crops are at most 800px on their longest side. Reduce quality
    // first, then scale both axes together without stretching the document.
    const result=await compress(data,n?[{resize:{width:Math.max(1,Math.round(width*0.8**n))}}]:[],
      {format:SaveFormat.JPEG,compress:0.82-n*0.06,base64:true});
    if(!n)width=result.width;
    photo.data="data:image/jpeg;base64,"+result.base64;
    if(result.uri?.startsWith("file:") && result.uri!==data)try{new File(result.uri).delete()}catch{}
    if(photo.data.length<=insurancePhotoTargetLength)break;
  }
  if(!insuranceAttachmentValid(photo))throw Error("Crop the document more closely or choose a smaller photo.");
  return photo;
}
