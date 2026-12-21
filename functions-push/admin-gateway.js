"use strict";
const {timingSafeEqual,createHash}=require("node:crypto");
// Callable transport accepts only verified gateway credentials for privileged
// operations; downstream services still enforce verified live owner identity.
function adminGateway(request,secret,fail,{publicFeature=false}={}){
 const data=request.data;
 if(!data||typeof data!=="object"||Array.isArray(data))return fail("invalid-argument","Invalid request.");
 const {_ttcAdminGateway:provided,...clean}=data;
 if(publicFeature&&clean.action==="getFeatureAvailability"&&provided===undefined)return request;
 const expected=secret();
 if(typeof expected!=="string"||expected.length<32||typeof provided!=="string"||provided.length!==expected.length||
    !timingSafeEqual(createHash("sha256").update(provided).digest(),createHash("sha256").update(expected).digest())){
  return fail("permission-denied","Private administration console required.");
 }
 return {...request,data:clean};
}
module.exports={adminGateway};
