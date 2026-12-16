import { ImageManipulator, manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { File } from "expo-file-system";
import jpeg from "jpeg-js";
import { Buffer } from "buffer";
import { fromByteArray, toByteArray } from "base64-js";
import { rectifyCover, detectCoverQuad, fullPhotoFrame } from "./geometry";
if (!global.Buffer) global.Buffer = Buffer;

export function removeTemp(uri) {
  if (uri?.startsWith("file:")) try { new File(uri).delete(); } catch {}
}
const options = {compress:0.97, base64:true};
export async function load(uri, turn = 0) {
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
export async function crop(image,q,shadow) {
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
export async function saveCopy(preview) {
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
