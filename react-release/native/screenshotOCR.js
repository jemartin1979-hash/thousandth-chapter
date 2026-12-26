// Only an explicitly selected local URI is accepted. No cloud OCR or media enumeration.
import {Platform} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import {browserOCRAvailable,recognizeBrowserScreenshot} from "./screenshotBrowserOCR";
const native=Platform.OS==="web"?null:requireOptionalNativeModule("TTCScreenshotOCR");
export const screenshotOCRAvailable=()=>Platform.OS==="web"?browserOCRAvailable():typeof native?.recognize==="function";
export async function recognizeScreenshot(uri){
 if(Platform.OS==="web")return await recognizeBrowserScreenshot(uri);
 if(!/^file:\/\/|^content:\/\//i.test(uri)||!native)throw Error("Screenshot recognition is not available on this device.");
 return await native.recognize(uri);
}
