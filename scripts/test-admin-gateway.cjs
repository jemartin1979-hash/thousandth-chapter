"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{generateKeyPairSync,sign}=require("node:crypto");
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
const {publicKey,privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const auth={uid:"owner",token:{email_verified:true}},authorization="Bearer fixture.jwt.token",rawRequest={headers:{authorization}};
const now=Date.now(),iat=Math.floor(now/1000),options={publicKey,now:()=>now};
(async()=>{
 for(const root of ["functions","functions-push"]){
  const {adminGateway,signedMessage}=require("../"+root+"/admin-gateway");
  const data={action:"members",filters:{b:[1,null,"book"],a:false}};
  const request={data,auth,rawRequest};
  const proof=(endpoint,body=data,at=iat,token=authorization,key=privateKey)=>({iat:at,sig:sign("sha256",Buffer.from(signedMessage(endpoint,at,token,body)),{key,dsaEncoding:"ieee-p1363"}).toString("base64url")});
  const gate=(r,endpoint="betaAdministration",opt=options)=>adminGateway(r,endpoint,fail,opt);
  const signed={...request,data:{...data,_ttcAdminGateway:proof("betaAdministration")}};
  assert.throws(()=>gate(request),{code:"permission-denied"});
  const gated=gate(signed);assert.deepEqual(gated.data,data);assert.equal(gated.auth,auth);
  for(const p of ["legacy-shared-secret",{},null,{iat,sig:"x".repeat(86)},proof("ttcCatalogReview"),proof("betaAdministration",data,iat-31),proof("betaAdministration",data,iat+6),proof("betaAdministration",data,iat,"Bearer another.jwt.token"),proof("betaAdministration",data,iat,authorization,generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey)])assert.throws(()=>gate({...request,data:{...data,_ttcAdminGateway:p}}),{code:"permission-denied"});
  assert.throws(()=>gate({...signed,data:{...signed.data,action:"mode"}}),{code:"permission-denied"});
  assert.throws(()=>gate({...signed,data:{...signed.data,filters:{a:true,b:data.filters.b}}}),{code:"permission-denied"});
  assert.throws(()=>gate({...signed,rawRequest:{headers:{authorization:"Bearer different.jwt.token"}}}),{code:"permission-denied"});
  assert.throws(()=>gate({...signed,rawRequest:undefined}),{code:"permission-denied"});
  for(const endpoint of ["sendInvitation","adminTesterEmail","ttcCatalogReview"])assert.deepEqual(gate({...request,data:{...data,_ttcAdminGateway:proof(endpoint)}},endpoint).data,data);
  const feature={data:{action:"getFeatureAvailability"}};
  assert.equal(gate(feature,"betaAdministration",{...options,publicFeature:true}),feature);
  assert.throws(()=>gate(feature),{code:"permission-denied"});
  assert.throws(()=>gate({data:{action:"setFeatureAvailability"}},"betaAdministration",{...options,publicFeature:true}),{code:"permission-denied"});
 }
 const account=fs.readFileSync("functions/index.js","utf8"),push=fs.readFileSync("functions-push/index.js","utf8");
 for(const endpoint of ["sendInvitation","adminTesterEmail","ttcCatalogReview"])assert(account.includes(`privateAdmin(request,'${endpoint}')`));
 assert(push.includes("adminGateway(request,'betaAdministration',fail,{publicFeature:true})"));
 assert(!account.includes("TTC_ADMIN_GATEWAY_SECRET")&&!push.includes("TTC_ADMIN_GATEWAY_SECRET"));
 console.log("PASS signed gateway: direct denial, endpoint/payload/token binding, short expiry, wrong key rejection, public feature read and owner identity preservation");
})().catch(e=>{console.error(e);process.exitCode=1});
