import {initializeAppCheck,ReCaptchaEnterpriseProvider,getToken} from "firebase/app-check";
import {setAppCheckTokenProvider} from "../port/firebaseTransport";
// Deployment supplies the public site key registered for the exact Firebase
// web app and allowed domain. Missing config keeps monitor-only compatibility.
export function configureTtcAppCheck(app){
 const key=process.env.EXPO_PUBLIC_TTC_APP_CHECK_WEB_SITE_KEY;
 if(!key)return false;
 try{
  const attestation=initializeAppCheck(app,{provider:new ReCaptchaEnterpriseProvider(key),isTokenAutoRefreshEnabled:true});
  setAppCheckTokenProvider(async()=> (await getToken(attestation,false)).token);
  return true;
 }catch{
  setAppCheckTokenProvider(null);
  return false;
 }
}
