import React from "react";
import {GoogleAuthProvider,OAuthProvider,signInWithPopup} from "firebase/auth";
import {signInAvailable} from "./access";
import {Button} from "./ui";
export function Providers({auth,wait,busy,message,inFlight}){
 async function login(method){
  if(busy||inFlight.current)return;
  inFlight.current=true;message("");wait(true);
  try{
   if(!(await signInAvailable(method)))return message("This sign-in method is unavailable.");
   await signInWithPopup(auth,method==="google"?new GoogleAuthProvider():new OAuthProvider("apple.com"));
  }catch(e){
   if(!["auth/popup-closed-by-user","auth/cancelled-popup-request"].includes(e.code))message("Sign-in failed. Try again or use your existing email and password.");
  }finally{inFlight.current=false;wait(false)}
 }
 return <><Button signInMethod="Google" disabled={busy} onPress={()=>login("google")}>Sign In With Google</Button><Button signInMethod="Apple" disabled={busy} onPress={()=>login("apple")}>Sign In With Apple</Button></>
}
