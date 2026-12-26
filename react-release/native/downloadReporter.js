import {releaseIdentity} from "./releaseIdentity";
import {firebaseFetch} from "../port/firebaseTransport";
import {deadline} from "../port/deadline";
export function downloadReporter(auth,account){
 const identity=releaseIdentity();
 const send=async event=>{
  if(auth.currentUser!==account)return;
  const {platform,build,version}=identity;
  const token=await deadline(()=>account.getIdToken(),5000);
  if(auth.currentUser!==account)return;
  await deadline(signal=>firebaseFetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/reportBetaAppActivity",{
   method:"POST",signal,headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
   body:JSON.stringify({data:{download:{...event,platform,build:build||"unknown",version}}})
  }),8000);
 };
 send.build=identity.build||"unknown";
 return send;
}
