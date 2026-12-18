"use strict";
const policyURL="https://thousandth-chapter-dev.web.app/update-policy.json";
const versionParts=v=>typeof v==="string"&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v)?v.split(".").map(Number):null;
const buildNumber=v=>typeof v==="string"||typeof v==="number"?(/^\d{1,10}$/.test(String(v))?Number(v):null):null;
const formatBuild=v=>buildNumber(v)===null?null:String(buildNumber(v)).padStart(3,"0");
function compareVersion(a,b){
 const x=versionParts(a),y=versionParts(b);
 if(!x||!y)throw Error("Invalid release version.");
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;
 return 0;
}
function installedRelease({platform,nativeVersion,nativeBuild,config}){
 const native=platform==="android"||platform==="ios";
 const version=native&&versionParts(nativeVersion)?nativeVersion:config.version;
 const binary=native?buildNumber(nativeBuild):null;
 // Android's store version code and TTC's build label are different numbers.
 // Show the embedded TTC label separately rather than treating them as equal.
 const label=platform==="ios"&&binary!==null?formatBuild(binary):version===config.version?formatBuild(config.ios?.buildNumber):null;
 return {platform,version,build:label,nativeBuild:binary,verifiedNative:native?binary!==null&&!!versionParts(nativeVersion):false};
}
function comparePolicy(installed,p){
 if(!p||p.beta!==true||!versionParts(p.latest))throw Error("Release information unavailable.");
 const comparison=compareVersion(p.latest,installed.version);
 const native=installed.platform==="android"||installed.platform==="ios";
 const latestBuild=native?(formatBuild(p.nativeReleaseBuilds?.[installed.platform])||formatBuild(p.releaseBuild)):formatBuild(p.releaseBuild);
 const latestBinary=buildNumber(p.nativeBuilds?.[installed.platform]);
 let status=comparison>0?"update":comparison<0?"newer":"version";
 // Compare exact distribution counters for native binaries when both are known.
 if(comparison===0){
  const remote=native?latestBinary:buildNumber(latestBuild);
  const local=native?installed.nativeBuild:buildNumber(installed.build);
  if(remote!==null&&local!==null)status=remote>local?"update":remote<local?"newer":"current";
 }
 return {status,version:p.latest,build:latestBuild,nativeBuild:latestBinary,updateClassification:p.updateClassification==="recommended"?"recommended":p.updateClassification===undefined||p.updateClassification==="optional"?"optional":null};
}
function updateNotice(result){
 if(result?.status!=="update")return null;
 const recommended=result.updateClassification==="recommended";
 return {headline:recommended?"Recommended Update":"An update is available.",description:recommended?"We recommend installing this update soon. You can continue using your current version.":null,dismissLabel:"Update Later"};
}
async function checkPublishedRelease(installed,{signal,fetcher=globalThis.fetch,timeoutMs=10000,now=Date.now}={}){
 if(signal?.aborted)throw Error("Check cancelled.");
 const controller=new AbortController();
 let id,abort;
 const cancelled=new Promise((_,reject)=>{
  abort=()=>{controller.abort();reject(Error("Check cancelled."));};
  signal?.addEventListener("abort",abort,{once:true});
  if(signal?.aborted)abort();
  id=setTimeout(()=>{controller.abort();reject(Error("Release check timed out."))},timeoutMs);
 });
 const task=Promise.resolve().then(async()=>{
  const path=installed.platform==="web"?"/update-policy.json":policyURL;
  const response=await fetcher(path+"?check="+now(),{method:"GET",cache:"no-store",headers:{"Cache-Control":"no-cache"},signal:controller.signal});
  if(!response.ok)throw Error("Release information unavailable.");
  return comparePolicy(installed,await response.json());
 });
 try{return await Promise.race([task,cancelled]);}
 finally{clearTimeout(id);signal?.removeEventListener("abort",abort);}
}
module.exports={compareVersion,installedRelease,comparePolicy,checkPublishedRelease,updateNotice};
