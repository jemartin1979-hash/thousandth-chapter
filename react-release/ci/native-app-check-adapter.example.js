// Integration example only. Do not include in a beta bundle until native
// RNFirebase SDK versions, config plugins and exact app registrations are
// verified. For an isolated QA harness use a QA-only createFirebaseTransport,
// NOT the production singleton below. The current TTC beta uses production.
import {getApp} from '@react-native-firebase/app';
import {initializeAppCheck as initializeNative,getToken as getNativeToken} from '@react-native-firebase/app-check';
import {initializeAppCheck as initializeJs,CustomProvider,getToken as getJsToken} from 'firebase/app-check';
import {configureNativeAppCheck} from '../port/nativeAppCheckBridge';
import {setAppCheckTokenProvider} from '../port/firebaseTransport';
export function configureTtcAppCheck(app){
 const expectedNativeAppId=process.env.EXPO_PUBLIC_TTC_APP_CHECK_NATIVE_APP_ID;
 if(!expectedNativeAppId)return false;
 try{
  return configureNativeAppCheck({app,nativeApp:getApp(),expectedProject:'thousandth-chapter-dev',expectedNativeAppId,initializeNative,getNativeToken,initializeJs,CustomProvider,getJsToken,setTransportProvider:setAppCheckTokenProvider});
 }catch{
  setAppCheckTokenProvider(null);
  return false;
 }
}
