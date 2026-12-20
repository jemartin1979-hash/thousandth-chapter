import {accountRequest} from "./access";
import {betaCandidate} from "./releaseChannel";
import {isBetaOwner} from "./owner";
const member=new Set(["submitCatalogCover","catalogCoverStatus","listMyCatalogCovers","withdrawCatalogCover"]);
const owner=new Set(["listSubmittedCovers","submittedCoverDetails","approveSubmittedCover","rejectSubmittedCover","removeSubmittedCover"]);
export async function catalogCoverRequest(account,action,data={}){
 if(!betaCandidate||!account?.uid||account.emailVerified!==true||account.isAnonymous||!account.getIdToken||(!member.has(action)&&!owner.has(action))||owner.has(action)&&!isBetaOwner(account))throw Error("Catalog cover service unavailable.");
 const token=await account.getIdToken();
 const endpoint=owner.has(action)?"ttcCatalogReview":"ttcCatalogPropose";
 const r=await accountRequest("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/"+endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data:{...data,action}})},45000);
 let payload;try{payload=await r.json()}catch{}
 if(!r.ok||!payload?.result||payload.error){
  const code=payload?.error?.status;
  const known={ABORTED:"The cover or edition changed. Reopen the review.",RESOURCE_EXHAUSTED:"Daily submission limit reached. Try again tomorrow.",PERMISSION_DENIED:"The account is not authorized for this cover action.",FAILED_PRECONDITION:"The saved edition or cover could not be verified. Refresh and check its ISBN and status.",NOT_FOUND:"The cover is no longer available.",INVALID_ARGUMENT:"Check the selected image and edition, or update if the service is unavailable."};
  throw Error(known[code]||"Cover change not confirmed. Reopen the review before retrying.");
 }
 return payload.result;
}
