// Only an explicitly selected local URI is accepted. No cloud OCR or media enumeration.
import {Platform} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
const native=Platform.OS==="web"?null:requireOptionalNativeModule("TTCScreenshotOCR");
export const screenshotOCRAvailable=()=>Platform.OS==="web"
 ? typeof globalThis.TextDetector==="function"&&typeof globalThis.createImageBitmap==="function"
 : typeof native?.recognize==="function";
export async function recognizeScreenshot(uri){
 if(Platform.OS!=="web"){
  if(!/^file:\/\/|^content:\/\//i.test(uri)||!native)throw Error("Screenshot recognition is not available on this device.");
  return await native.recognize(uri);
 }
 if(!screenshotOCRAvailable())throw Error("This browser cannot recognize screenshots locally.");
 if(!/^(?:blob:|data:image\/)/i.test(uri))throw Error("Select a local image.");
 const blob=await (await fetch(uri)).blob();
 if(blob.size>22.5*1024*1024)throw Error("Choose a smaller screenshot.");
 const image=await createImageBitmap(blob);
 try{
  if(image.width*image.height>24_000_000)throw Error("Choose a smaller screenshot.");
  const hits=await new globalThis.TextDetector().detect(image);
  return hits.map(({rawValue,boundingBox:b})=>({text:rawValue,left:b.x/image.width,top:b.y/image.height,right:(b.x+b.width)/image.width,bottom:(b.y+b.height)/image.height}));
 }finally{image.close();}
}
