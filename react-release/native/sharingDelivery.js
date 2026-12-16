import {lists} from "./sharing";
export function createSharingDelivery({getAccount,callable}){
 if(typeof getAccount!=="function"||typeof callable!=="function")throw Error("Sharing unavailable.");
 return async request=>{
  const account=getAccount(),{action,id}=request;
  if(!account?.uid||account.emailVerified!==true)throw Error("Verified sign-in required.");
  const profile=["leave","revoke","setAccess","editCollections","editRole","editBorrowing"];
  if(![...profile,"invite","accept","decline","resend"].includes(action))throw Error("Invalid connection action.");
  let payload={action};
  if(action==="invite"){
   const email=String(request.email||"").trim().toLowerCase(),collections=lists(request.collections);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||email===account.email?.toLowerCase()||!collections.length)throw Error("Invalid invitation.");
   payload={...payload,email,collections};
  }else{
   if(!/^[a-f0-9]{64}$/.test(id))throw Error("Invalid connection.");
   payload.id=id;
   if(action==="setAccess"){if(!["accepted","paused"].includes(request.status))throw Error("Invalid access.");payload.status=request.status}
   if(action==="editCollections"){payload.collections=lists(request.collections);if(!payload.collections.length)throw Error("Choose a list.")}
   if(action==="editRole"){if(!["viewer","contributor"].includes(request.role))throw Error("Invalid role.");payload.role=request.role}
   if(action==="editBorrowing"){if(typeof request.allowed!=="boolean")throw Error("Invalid borrowing setting.");payload.allowed=request.allowed}
  }
  const response=await callable(profile.includes(action)?"libraryProfileConnections":"libraryConnections",payload);
  if(getAccount()?.uid!==account.uid)throw Error("Account changed.");
  return response?.data??response;
 }
}
