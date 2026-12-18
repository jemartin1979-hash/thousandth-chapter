import {firebaseFetch} from "../port/firebaseTransport";
import {pageReads} from "../port/readCache";
import {invalidateConnections} from "./sharing";
import {deadline} from "../port/deadline";
import {createFeedbackDelivery} from "./feedbackDelivery";
import {createSharingDelivery} from "./sharingDelivery";
import {Platform} from "react-native";
import * as Crypto from "expo-crypto";
import {createLoanDelivery,createContributorDelivery} from "./loanDelivery";
const callableNames=new Set(["submitFeedback","libraryConnections","libraryProfileConnections","getExpiredLibraryPage","claimFreeIsbnScan"]);
export function liveCallable(auth,uid){
 return async(name,data)=>{
  const user=auth.currentUser;
  if(!callableNames.has(name)||user?.uid!==uid||user.emailVerified!==true)throw Error("Verified account required.");
  const guard=()=>{if(auth.currentUser!==user)throw Error("Account changed.");};
  const request=async()=>{
  const token=await deadline(()=>user.getIdToken());guard();
  const mutation=["libraryConnections","libraryProfileConnections"].includes(name)&&!["loanBookStatus","loanBooksStatus"].includes(data.action);
  if(mutation)invalidateConnections(user);
  try{const result=await deadline(async signal=>{
   const r=await firebaseFetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/"+name,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},signal,body:JSON.stringify({data})});
   const body=await r.json();guard();
   if(!r.ok||body.error||!("result" in body)){
    const error=Error("Unable to confirm the request. Check your connection and refresh before retrying.");
    if(r.status===400&&body.error?.status==="INVALID_ARGUMENT")error.code="invalid-argument";
    throw error;
   }
   return {data:body.result};
  },30000);guard();return result;}finally{if(mutation)invalidateConnections(user)}
  };
  if(name==="getExpiredLibraryPage"){const result=await pageReads.read(user,"retainedLibrary",data,request,{ttl:90000});guard();return result;}
  return request();
 };
}
export function liveServices(auth,account){
 const callable=liveCallable(auth,account.uid),getAccount=()=>auth.currentUser?.uid===account.uid?auth.currentUser:null;
 const platform=Platform.OS==="ios"?"ios":Platform.OS==="web"?"web":"android-dev";
 return {
  feedbackDelivery:createFeedbackDelivery({getAccount,callable,platform,testFlight:Platform.OS==="ios"}),
  sharingDelivery:createSharingDelivery({getAccount,callable}),
  loanDelivery:createLoanDelivery(callable,()=>Crypto.randomUUID()),
  contributorDelivery:createContributorDelivery(callable)
 };
}
