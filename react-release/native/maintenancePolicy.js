export const DEFAULT_MAINTENANCE_MESSAGE="Access is temporarily blocked for database maintenance. Please try again later.";
export function maintenanceMessage(value){return typeof value==="string"&&value.trim()?value.trim().slice(0,500):DEFAULT_MAINTENANCE_MESSAGE;}
export function maintenanceStatus(value){return {enabled:value?.enabled===true,message:maintenanceMessage(value?.message),revision:Number.isSafeInteger(value?.revision)?value.revision:0};}
export function maintenanceError(message){const e=Error(maintenanceMessage(message));e.status="maintenance";e.maintenanceMessage=e.message;return e;}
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

