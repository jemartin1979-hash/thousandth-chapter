import { Platform } from "react-native";
import {cutout,png,fits,MAX_DATA_URL} from "./freeform";
import { ImageManipulator, manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import jpeg from "jpeg-js";
import { Buffer } from "buffer";
import { fromByteArray, toByteArray } from "base64-js";
import { rectifyCover, detectCoverQuad, fullPhotoFrame, insetCoverQuad } from "./geometry";
if (!global.Buffer) global.Buffer = Buffer;

export function removeTemp(uri) {
  if (uri?.startsWith("file:")) try { new File(uri).delete(); } catch {}
}
// iOS ImageManipulator resolves HTTPS URLs as filesystem paths and rejects
// them before decoding. Give it a correctly typed, app-owned local file.
const MAX_ONLINE_PHOTO = 22.5 * 1024 * 1024;
function photoExtension(bytes) {
  if (!bytes?.length || bytes.length > MAX_ONLINE_PHOTO) return null;
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return "jpg";
  if (bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71 &&
      bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10) return "png";
  if (bytes[0]===82 && bytes[1]===73 && bytes[2]===70 && bytes[3]===70 &&
      bytes[8]===87 && bytes[9]===69 && bytes[10]===66 && bytes[11]===80) return "webp";
  return null;
}
const unavailable = () => new Error("This online cover could not be opened. Try again, or choose a photo.");
function checkActive(signal) { if (signal?.aborted) throw unavailable(); }
export async function prepareOnlinePhoto(url, {getCachedSource, signal} = {}) {
  if (!/^https:\/\//i.test(url) || /[\r\n]/.test(url)) throw unavailable();
  let bytes, ext, fromCache=false;
  if(getCachedSource) try {
    const uri=await getCachedSource(url);
    if(uri?.startsWith("file:")){
      const file=new File(uri);
      if(file.exists && file.size>0 && file.size<=MAX_ONLINE_PHOTO){
        const cached=await file.bytes();
        const type=photoExtension(cached);
        if(type){bytes=cached;ext=type;fromCache=true;}
      }
    }
  } catch {} // An unavailable cache entry must not prevent a fresh download.
  checkActive(signal);
  if(!bytes){
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal?.addEventListener("abort",abort);
    const timer=setTimeout(abort,15000);
    try{
      checkActive(signal);
      const response=await fetch(url,{signal:controller.signal,credentials:"omit"});
      if(!response.ok || Number(response.headers.get("content-length"))>MAX_ONLINE_PHOTO)throw unavailable();
      bytes=new Uint8Array(await response.arrayBuffer());
      ext=photoExtension(bytes);
      if(!ext||controller.signal.aborted)throw unavailable();
    }catch{throw unavailable();}
    finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
  }
  checkActive(signal);
  // The persistent cache uses a generic .img extension. Stage one correctly
  // named copy for the editor without modifying or deleting that cache entry.
  const file=new File(Paths.cache,"ttc-crop-"+Date.now()+"-"+Math.random().toString(36).slice(2)+"."+ext);
  try {
    file.create();
    file.write(bytes);
    return {uri:file.uri,fromCache};
  }catch{
    removeTemp(file.uri);
    throw unavailable();
  }
}
const options = {compress:0.97, base64:true};
export async function load(uri, turn = 0, detectEdges = true, onPrepared) {
  // Normalize orientation before choosing the long axis. Avoid a full-size JPEG round trip.
  const context = ImageManipulator.manipulate(uri);
  let raw, resized, image;
  try {
    if (turn) context.rotate(turn);
    raw = await context.renderAsync();
    const axis = raw.width > raw.height ? "width" : "height";
    if (raw[axis] > 1920) {
      context.resize({[axis]:1920});
      resized = await context.renderAsync();
    }
    image = await (resized || raw).saveAsync({...options,format:SaveFormat.JPEG});
  } finally {
    resized?.release();
    raw?.release();
    context.release();
  }
  if (!detectEdges) return {...image,points:fullPhotoFrame(),detected:false,turn};
  // Show the normalized full frame immediately; continue optional edge scan
  // asynchronously while the editor keeps apply/drag actions disabled.
  onPrepared?.({...image,points:fullPhotoFrame(),detected:false,turn});
  let small;
  try {
    const axis = image.width > image.height ? "width" : "height";
    small = await manipulateAsync(image.uri,[{resize:{[axis]:Math.min(image[axis],360)}}],options);
    const scan = decode(small);
    return {...image,...detectCoverQuad(scan.data,scan.width,scan.height),turn};
  } catch {
    // Edge detection is optional. The captured photo is still editable.
    return {...image,points:fullPhotoFrame(),detected:false,turn};
  } finally {
    if (small?.uri !== image.uri) removeTemp(small?.uri);
  }
}
function decode(image) {
  return jpeg.decode(toByteArray(image.base64), {
    useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 160,
  });
}
function encoded(result,quality) {
  return "data:image/jpeg;base64,"+fromByteArray(jpeg.encode(result,quality).data);
}
export async function crop(image,q,shadow,trimPixels=0) {
  q=insetCoverQuad(q,image.width,image.height,trimPixels);
  const [a,b,c,d]=q;
  if (!shadow && a.x===d.x && a.y===b.y && c.x===b.x && c.y===d.y) {
    if(a.x===0 && a.y===0 && c.x===1 && c.y===1) return image;
    const originX=Math.round(a.x*image.width),originY=Math.round(a.y*image.height);
    const width=Math.round(c.x*image.width)-originX,height=Math.round(c.y*image.height)-originY;
    return manipulateAsync(image.uri,[{crop:{originX,originY,width,height}}],{compress:0.97});
  }
  const result=rectifyCover(decode(image),q,shadow,1440);
  return {uri:encoded(result,92),width:result.width,height:result.height};
}
// Encode a transparent cutout at the normal saved-cover size when possible.
// Use the platform PNG encoder for lossless compression; a bounded stored PNG
// remains a portable fallback and never risks an oversized Firestore document.
export async function freeformCrop(image,points) {
  const raw=decode(image),result=cutout(raw,points,800),bytes=png(result);
  const dataUrl=b=>"data:image/png;base64,"+fromByteArray(b);
  let input,output;
  try {
    if(Platform.OS==="web") input=dataUrl(bytes);
    else {const file=new File(Paths.cache,"ttc-cutout-"+Date.now()+"-"+Math.random().toString(36).slice(2)+".png");input=file.uri;file.create();file.write(bytes);}
    output=await manipulateAsync(input,[],{format:SaveFormat.PNG,base64:true});
    const uri=output.base64&&"data:image/png;base64,"+output.base64;
    if(uri&&uri.length<=MAX_DATA_URL)return {uri,width:result.width,height:result.height,freeform:true};
  }catch{}finally{removeTemp(input);if(output?.uri!==input)removeTemp(output?.uri)}
  let fallback=result,encoded=bytes;
  for(let max=600;!fits(encoded)&&max>=200;max-=50){fallback=cutout(raw,points,max);encoded=png(fallback)}
  if(!fits(encoded))throw Error("The cutout is too large to save.");
  return {uri:dataUrl(encoded),width:fallback.width,height:fallback.height,freeform:true};
}
// Rotate the already-cropped pixels, without reopening or recropping the
// original. Preserve transparent cutout alpha and its size budget.
// A user can retry edge detection from the full-resolution, already
// oriented image instead of relying on the first, lower-resolution outline.
export async function redetectCover(image) {
 let small;
 try{
   const axis=image.width>image.height?"width":"height";
   small=await manipulateAsync(image.uri,[{resize:{[axis]:Math.min(image[axis],540)}}],options);
   const scan=decode(small);return detectCoverQuad(scan.data,scan.width,scan.height);
 }finally{if(small?.uri!==image.uri)removeTemp(small?.uri);}
}
export async function rotatePreview(preview) {
  const transparent=preview.freeform===true;
  let input=preview.uri,staged,output;
  try{
    if(Platform.OS!=="web"&&/^data:image\/(?:jpeg|png);base64,/.test(input)){
      const file=new File(Paths.cache,"ttc-rotate-"+Date.now()+"-"+Math.random().toString(36).slice(2)+(transparent?".png":".jpg"));
      staged=file.uri;file.create();file.write(toByteArray(input.split(",")[1]));input=staged;
    }
    output=await manipulateAsync(input,[{rotate:90}],{base64:true,format:transparent?SaveFormat.PNG:SaveFormat.JPEG,compress:transparent?1:.97});
    if(!output.base64)throw Error("Missing rotated photo");
    const uri="data:image/"+(transparent?"png":"jpeg")+";base64,"+output.base64;
    if(transparent&&uri.length>MAX_DATA_URL)throw Error("The rotated cutout is too large to save.");
    return {uri,width:output.width,height:output.height,...(transparent?{freeform:true}:null)};
  }finally{if(output?.uri!==input)removeTemp(output?.uri);removeTemp(staged);}
}
export async function saveCopy(preview) {
  if(preview.freeform){if(!/^data:image\/png;base64,/.test(preview.uri)||preview.uri.length>MAX_DATA_URL)throw Error("Invalid transparent photo");return preview.uri;}
  const axis=preview.width>preview.height?"width":"height";
  const actions=preview[axis]>800?[{resize:{[axis]:800}}]:[];
  let output;
  try {
    output=await manipulateAsync(preview.uri,actions,{...options,compress:0.83});
    if(!output.base64) throw Error("Missing encoded image");
    return "data:image/jpeg;base64,"+output.base64;
  } catch(error) {
    if(!preview.uri.startsWith("data:")) throw error;
    const raw=decode({base64:preview.uri.split(",")[1]});
    return encoded(rectifyCover(raw,fullPhotoFrame(),false,800),83);
  } finally {
    if(output?.uri!==preview.uri) removeTemp(output?.uri);
  }
}
