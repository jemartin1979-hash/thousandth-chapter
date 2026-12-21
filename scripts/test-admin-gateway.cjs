"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
const secret="fixture-only-".repeat(4);
for(const root of ["functions","functions-push"]){
 const {adminGateway}=require("../"+root+"/admin-gateway");
 const auth={uid:"owner",token:{email_verified:true}},request={data:{action:"members"},auth};
 assert.throws(()=>adminGateway(request,()=>secret,fail),{code:"permission-denied"});
 for(const invalid of ["",secret+"x","x".repeat(secret.length),123])assert.throws(()=>adminGateway({...request,data:{...request.data,_ttcAdminGateway:invalid}},()=>secret,fail),{code:"permission-denied"});
 assert.throws(()=>adminGateway({...request,data:{...request.data,_ttcAdminGateway:secret}},()=>"",fail),{code:"permission-denied"});
 const gated=adminGateway({...request,data:{...request.data,_ttcAdminGateway:secret}},()=>secret,fail);
 assert.deepEqual(gated.data,{action:"members"});assert.equal(gated.auth,auth);
 const feature={data:{action:"getFeatureAvailability"}};
 assert.equal(adminGateway(feature,()=>{throw Error("Public reads must not need secret");},fail,{publicFeature:true}),feature);
 assert.throws(()=>adminGateway(feature,()=>secret,fail),{code:"permission-denied"});
 const fromWorker=adminGateway({data:{...feature.data,_ttcAdminGateway:secret}},()=>secret,fail,{publicFeature:true});
 assert.deepEqual(fromWorker.data,feature.data);
 assert.throws(()=>adminGateway({data:{action:"setFeatureAvailability"}},()=>secret,fail,{publicFeature:true}),{code:"permission-denied"});
}
const account=fs.readFileSync("functions/index.js","utf8"),push=fs.readFileSync("functions-push/index.js","utf8");
for(const name of ["sendInvitation","adminTesterEmail","ttcCatalogReview"]){
 const start=account.indexOf("exports."+name+" =")>=0?account.indexOf("exports."+name+" ="):account.indexOf("exports."+name+"=");
 const end=account.indexOf("exports.",start+8);
 assert(start>=0);const body=account.slice(start,end>=0?end:undefined);assert(body.includes("privateAdmin(request)")&&body.includes("adminGatewaySecret"));
}
assert(push.includes("adminGateway(request,()=>adminGatewaySecret.value(),fail,{publicFeature:true})"));
console.log("PASS private admin gateway secret, direct-call denial, public feature read, unchanged downstream owner identity and secret stripping");
