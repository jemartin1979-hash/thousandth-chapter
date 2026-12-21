import {isBetaOwner} from "../native/owner";
import {pageReads} from "../port/readCache";
import {maintenanceStatus} from "../native/maintenancePolicy";
const endpoints=new Set(["betaAdministration","adminTesterEmail","ttcCatalogReview"]);
export async function adminRequest(account,endpoint,data,signal){
 if(!isBetaOwner(account)||!endpoints.has(endpoint))throw Error("Owner access required.");
 const token=await account.getIdToken();
 const response=await fetch("/api/admin/"+endpoint,{method:"POST",credentials:"same-origin",cache:"no-store",signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data})});
 let payload;try{payload=await response.json()}catch{}
 if(!response.ok||!payload?.result||payload.error)throw Error("Change or request not confirmed. Refresh server status before retrying.");
 return payload.result;
}
const coverActions=new Set(["listSubmittedCovers","submittedCoverDetails","approveSubmittedCover","rejectSubmittedCover","removeSubmittedCover"]);
export function adminCoverRequest(account,action,data={}){
 if(!coverActions.has(action))throw Error("Catalog review unavailable.");
 return adminRequest(account,"ttcCatalogReview",{...data,action});
}
export const readMaintenance=(account,fresh=false)=>pageReads.read(account,"maintenance",["policy"],async signal=>maintenanceStatus(await adminRequest(account,"betaAdministration",{action:"getMaintenance"},signal)),{fresh,ttl:90000});
export async function saveMaintenance(account,draft){
 const value=maintenanceStatus(await adminRequest(account,"betaAdministration",{action:"setMaintenance",enabled:draft.enabled,message:draft.message,revision:draft.revision}));
 pageReads.invalidate(account,"maintenance");return value;
}
