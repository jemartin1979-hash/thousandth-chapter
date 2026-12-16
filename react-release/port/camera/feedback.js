import {Vibration,Platform} from "react-native";
import {requireOptionalNativeModule} from "expo-modules-core";
import {normISBN,validISBN} from "../core";
const tones=requireOptionalNativeModule?.("TTCScanFeedback");
export function scanFeedback(valid){
 try {Vibration?.vibrate(valid?65:Platform.OS==="ios"?[0,100]:[0,65,40,65])}catch{}
 try {tones?.play(valid)?.catch(()=>{})}catch{}
}
export function resolveCodes(codes){
 const values=codes.map(c=>String(c?.value||"").trim().toUpperCase()).filter(Boolean);
 const raw=values.find(x=>validISBN(x));
 return {key:raw?normISBN(raw):values[0],isbn:raw?normISBN(raw):""};
}
