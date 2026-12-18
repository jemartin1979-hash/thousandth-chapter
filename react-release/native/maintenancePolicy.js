import {accountRequest} from "./access";
import {pageReads} from "../port/readCache";
import { isBetaOwner } from "./owner";
export const DEFAULT_MAINTENANCE_MESSAGE="Access is temporarily blocked for database maintenance. Please try again later.";
const endpoint="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/betaAdministration";
export function maintenanceMessage(value){return typeof value==="string"&&value.trim()?value.trim().slice(0,500):DEFAULT_MAINTENANCE_MESSAGE;}
export function maintenanceStatus(value){return {enabled:value?.enabled===true,message:maintenanceMessage(value?.message),revision:Number.isSafeInteger(value?.revision)?value.revision:0};}
export function maintenanceError(message){const e=Error(maintenanceMessage(message));e.status="maintenance";e.maintenanceMessage=e.message;return e;}
async function call(account,data,signal){
 if(!isBetaOwner(account))throw Error("Owner access required.");
 const token=await account.getIdToken();
 const response=await accountRequest(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data}),signal});
 if(!response.ok)throw Error("Maintenance settings could not be confirmed. Refresh and try again.");
 return maintenanceStatus((await response.json()).result);
}
export const readMaintenance=(account,fresh=false)=>pageReads.read(account,"maintenance",["policy"],signal=>call(account,{action:"getMaintenance"},signal),{fresh,ttl:90000});
export async function saveMaintenance(account,draft){
 const value=await call(account,{action:"setMaintenance",enabled:draft.enabled,message:draft.message,revision:draft.revision});
 pageReads.invalidate(account,"maintenance");return value;
}
// One status subscription, independent of the active screen. Server rules and
// callable guards remain authoritative when a device is offline or older.
export function watchMaintenance(auth,receive,failed){
 const {getFirestore,doc,onSnapshot}=require("firebase/firestore");
 return onSnapshot(doc(getFirestore(auth.app),"appConfig","maintenance"),{includeMetadataChanges:true},snapshot=>{
  if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)receive(maintenanceStatus(snapshot.data()));
 },failed);
}

// A single listener on the signed-in user's own approval. A local/missing
// offline snapshot cannot be used to revoke or grant an account.
export function approvalSnapshot(snapshot){
 if(snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return null;
 return snapshot.exists()&&snapshot.data()?.enabled===true&&snapshot.data()?.deleting!==true;
}
export function watchApproval(auth,account,receive,failed){
 const {getFirestore,doc,onSnapshot}=require("firebase/firestore");
 return onSnapshot(doc(getFirestore(auth.app),"approvedUsers",account.uid),{includeMetadataChanges:true},snapshot=>{
  const approved=approvalSnapshot(snapshot);
  if(approved!==null){
   const raw=snapshot.data()?.accessRevisionV1;
   receive(approved,typeof raw==="string"&&/^[a-f0-9]{64}$/.test(raw)?raw:null);
  }else receive(null,null);
 },failed);
}

