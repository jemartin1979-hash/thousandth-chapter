"use strict";
const {createHash,createPublicKey,verify}=require("node:crypto");
// Public verification key only. The corresponding private key stays in the
// isolated Cloudflare Worker, never in Firebase, source control or the app.
const productionKey=createPublicKey({format:"jwk",key:{kty:"EC",crv:"P-256",x:"eTMM5tBCcjEofvj-4QBhXykH6Lw47GSUPYuhnrfKTLA",y:"xyX2YOhXMUBtAVSjBPQUcmZYzKpeQHSIX_Uu7ulyT1I"}});
const endpoints=new Set(["betaAdministration","sendInvitation","ttcCatalogReview","adminTesterEmail"]);
function canonical(value){
 if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
 throw Error("Invalid signed payload");
}
const digest=value=>createHash("sha256").update(value).digest("base64url");
function signedMessage(endpoint,iat,authorization,data){
 const body=canonical(data);
 if(Buffer.byteLength(body)>32768)throw Error("Invalid signed payload");
 return ["ttc-private-admin-v1:thousandth-chapter-dev",endpoint,String(iat),digest(authorization),digest(body)].join("\n");
}
function adminGateway(request,endpoint,fail,{publicFeature=false,publicKey=productionKey,now=Date.now}={}){
 const data=request.data;
 if(!data||typeof data!=="object"||Array.isArray(data))return fail("invalid-argument","Invalid request.");
 const {_ttcAdminGateway:proof,...clean}=data;
 if(publicFeature&&endpoint==="betaAdministration"&&clean.action==="getFeatureAvailability"&&proof===undefined)return request;
 let valid=false;
 try{
  const authorization=request.rawRequest?.headers?.authorization;
  const time=Math.floor(now()/1000);
  if(endpoints.has(endpoint)&&typeof authorization==="string"&&/^Bearer [A-Za-z0-9_.-]+$/.test(authorization)&&authorization.length<=12000&&proof&&typeof proof==="object"&&!Array.isArray(proof)&&Object.keys(proof).length===2&&Number.isSafeInteger(proof.iat)&&proof.iat<=time+5&&proof.iat>=time-30&&typeof proof.sig==="string"&&/^[A-Za-z0-9_-]{86}$/.test(proof.sig)){
   const signature=Buffer.from(proof.sig,"base64url");
   valid=signature.length===64&&signature.toString("base64url")===proof.sig&&verify("sha256",Buffer.from(signedMessage(endpoint,proof.iat,authorization,clean)),{key:publicKey,dsaEncoding:"ieee-p1363"},signature);
  }
 }catch{/* Fail closed for malformed or unverified proof. */}
 if(!valid)return fail("permission-denied","Private administration console required.");
 return {...request,data:clean};
}
module.exports={adminGateway,signedMessage};
