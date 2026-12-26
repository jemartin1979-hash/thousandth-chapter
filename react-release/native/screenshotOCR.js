// Only an explicitly selected local URI is accepted. No cloud OCR or media enumeration.
import {Platform} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import {browserOCRAvailable,recognizeBrowserScreenshot} from "./screenshotBrowserOCR";
// Discover the optional native module only when the screenshot editor opens.
// An older binary without the module retains the paste/manual-entry fallback.
let native;
function localModule(){
 if(Platform.OS==="web")return null;
 if(native===undefined)native=typeof requireOptionalNativeModule==="function"?requireOptionalNativeModule("TTCScreenshotOCR"):null;
 return native;
}
export const screenshotOCRAvailable=()=>Platform.OS==="web"?browserOCRAvailable():typeof localModule()?.recognize==="function";
export async function recognizeScreenshot(uri){
 if(Platform.OS==="web")return await recognizeBrowserScreenshot(uri);
 const engine=localModule();
 if(!/^file:\/\/|^content:\/\//i.test(uri)||!engine)throw Error("Screenshot recognition is not available on this device.");
 return await engine.recognize(uri);
}
