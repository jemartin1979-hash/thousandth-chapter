const assert=require("node:assert/strict");
const {installedRelease,comparePolicy,checkPublishedRelease,updateNotice}=require("./updateCheck");
const config={version:"1.25.3",ios:{buildNumber:"87"}};
const android=installedRelease({platform:"android",nativeVersion:"1.25.3",nativeBuild:"125005",config});
const ios=installedRelease({platform:"ios",nativeVersion:"1.25.3",nativeBuild:"86",config});
const web=installedRelease({platform:"web",config});
const policy={beta:true,latest:"1.25.3",releaseBuild:"087",nativeBuilds:{android:125005,ios:87}};
assert.equal(android.build,"087");assert.equal(android.nativeBuild,125005);
assert.equal(ios.build,"086");
assert.equal(comparePolicy(android,policy).status,"current");
assert.equal(comparePolicy(ios,policy).status,"update");
assert.equal(comparePolicy(web,policy).status,"current");
assert.equal(comparePolicy(android,{beta:true,latest:"1.25.2"}).status,"newer");
assert.equal(comparePolicy(android,{beta:true,latest:"1.25.3"}).status,"version");
assert.equal(comparePolicy(android,{...policy,latest:"1.25.10"}).status,"update");
assert.throws(()=>comparePolicy(android,{beta:false,latest:"1.25.3"}));
assert.equal(installedRelease({platform:"android",nativeVersion:"1.25.1",nativeBuild:"125003",config}).build,null);
// Build-only differences matter when the marketing version is unchanged.
const p97={beta:true,latest:"1.25.3",releaseBuild:"097",nativeBuilds:{android:125015,ios:97},updateClassification:"recommended"};
const old=[
 installedRelease({platform:"android",nativeVersion:"1.25.3",nativeBuild:"125013",config}),
 installedRelease({platform:"ios",nativeVersion:"1.25.3",nativeBuild:"95",config}),
 installedRelease({platform:"web",config:{version:"1.25.3",ios:{buildNumber:"95"}}})
];
for(const installed of old){
 const result=comparePolicy(installed,p97);
 assert.equal(result.status,"update");assert.equal(result.updateClassification,"recommended");
 assert.deepEqual(updateNotice(result),{headline:"Recommended Update",description:"We recommend installing this update soon. You can continue using your current version.",dismissLabel:"Update Later"});
 for(const classification of [undefined,"optional","unknown","required",null]){
  const fallback=comparePolicy(installed,{...p97,updateClassification:classification});
  assert.equal(fallback.status,"update");assert.equal(fallback.updateClassification,classification===undefined||classification==="optional"?"optional":null);
  assert.deepEqual(updateNotice(fallback),{headline:"An update is available.",description:null,dismissLabel:"Update Later"});
 }
}
for(const [platform,build] of [["android","125015"],["ios","97"],["web",null]]){
 const installed=installedRelease({platform,nativeVersion:"1.25.3",nativeBuild:build,config:{version:"1.25.3",ios:{buildNumber:"97"}}});
 assert.equal(comparePolicy(installed,p97).status,"current");assert.equal(updateNotice(comparePolicy(installed,p97)),null);
}
const split={...p97,releaseBuild:"099",nativeBuilds:{android:125019,ios:101},nativeReleaseBuilds:{android:"101",ios:"101"}};
for(const [platform,binary] of [["android","125018"],["ios","100"]]){
 const installed=installedRelease({platform,nativeVersion:"1.25.3",nativeBuild:binary,config:{version:"1.25.3",ios:{buildNumber:"100"}}});
 assert.equal(comparePolicy(installed,split).status,"update");assert.equal(comparePolicy(installed,split).build,"101");
}
const unchangedWeb=installedRelease({platform:"web",config:{version:"1.25.3",ios:{buildNumber:"99"}}});
assert.equal(comparePolicy(unchangedWeb,split).status,"current");assert.equal(comparePolicy(unchangedWeb,split).build,"099");
assert.equal(updateNotice({status:"newer",updateClassification:"recommended"}),null);
assert.equal(updateNotice({status:"error"}),null);
assert.equal(updateNotice(null),null);
(async()=>{
 let calls=0;
 const result=await checkPublishedRelease(android,{fetcher:async (url,opts)=>{calls++;assert.equal(url,"https://thousandth-chapter-dev.web.app/update-policy.json?check=42");assert.equal(opts.method,"GET");assert.equal(opts.cache,"no-store");return {ok:true,json:async()=>policy}},now:()=>42});
 assert.equal(calls,1);assert.equal(result.status,"current");
 await assert.rejects(checkPublishedRelease(web,{fetcher:async()=>({ok:false})}));
 await assert.rejects(checkPublishedRelease(web,{timeoutMs:5,fetcher:()=>new Promise(()=>{})}),/timed out/i);
 console.log("Update check: native runtime identity, per-platform version comparison, old policy, HTTP failures and timeout PASS");
})().catch(e=>{console.error(e);process.exitCode=1});
