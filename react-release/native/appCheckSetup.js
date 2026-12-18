// Native App Check stays disabled unless the explicitly reviewed monitor-mode
// build supplies the registered native Firebase App ID. No debug provider.
// The web platform resolves its own appCheckSetup.web.js instead.
export function configureTtcAppCheck(app){
 const expectedNativeAppId=process.env.EXPO_PUBLIC_TTC_APP_CHECK_NATIVE_APP_ID;
 if(process.env.EXPO_PUBLIC_TTC_NATIVE_APP_CHECK_MODE!=="monitor"||!expectedNativeAppId)return false;
 const {setAppCheckTokenProvider}=require('../port/firebaseTransport');
 try{
  const {getApp}=require('@react-native-firebase/app');
  const {initializeAppCheck:initializeNative,getToken:getNativeToken,ReactNativeFirebaseAppCheckProvider}=require('@react-native-firebase/app-check');
  const {initializeAppCheck:initializeJs,CustomProvider,getToken:getJsToken}=require('firebase/app-check');
  const {configureNativeAppCheck}=require('../port/nativeAppCheckBridge');
  const initializeWithProvider=(nativeApp,options)=>{
   const provider=new ReactNativeFirebaseAppCheckProvider();
   provider.configure(options.provider.providerOptions);
   return initializeNative(nativeApp,{provider,isTokenAutoRefreshEnabled:true});
  };
  return configureNativeAppCheck({app,nativeApp:getApp(),expectedProject:'thousandth-chapter-dev',expectedNativeAppId,initializeNative:initializeWithProvider,getNativeToken,initializeJs,CustomProvider,getJsToken,setTransportProvider:setAppCheckTokenProvider});
 }catch{
  setAppCheckTokenProvider(null);
  return false;
 }
}
