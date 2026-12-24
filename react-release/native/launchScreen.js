import {Platform} from "react-native";
import * as SplashScreen from "expo-splash-screen";
import {createLaunchRelease} from "../port/startupPresentation";

// Arm independently of React layout, Firebase, cache parsing and cover IO.
// Release earlier on the first meaningful frame. Web has no native splash.
const native=Platform.OS!=="web"&&typeof SplashScreen.preventAutoHideAsync==="function"&&typeof SplashScreen.hideAsync==="function";
if(native)try{Promise.resolve(SplashScreen.preventAutoHideAsync()).catch(()=>{});}catch{}
export const releaseNativeLaunch=native?createLaunchRelease({hide:()=>SplashScreen.hideAsync()}):()=>{};
