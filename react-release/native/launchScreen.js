import {Platform} from "react-native";
import * as SplashScreen from "expo-splash-screen";

// Imported before App in the entry point. Keep the OS launch surface, not
// a blank React page, visible while local authentication/cache restore runs.
if(Platform.OS!=="web"&&typeof SplashScreen.preventAutoHideAsync==="function"){
  SplashScreen.preventAutoHideAsync().catch(()=>{});
}
let released=false;
export function releaseNativeLaunch(){
 if(released||Platform.OS==="web")return;
 released=true;
 try{SplashScreen.hideAsync?.().catch(()=>{released=false;});}catch{released=false;}
}
