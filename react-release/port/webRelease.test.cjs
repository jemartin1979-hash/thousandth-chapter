const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {expo}=require("../app.json");
const version=expo.version,build=String(Number(expo.ios.buildNumber)).padStart(3,"0");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ttc-web-release-test-"));
try {
 const web=path.join(dir,"web-dist"),entry=path.join(web,"_expo/static/js/web");
 fs.mkdirSync(entry,{recursive:true});
 const html=path.join(web,"index.html");
 fs.writeFileSync(html,"<html><head></head><body></body></html>");
 fs.writeFileSync(path.join(entry,"entry.js"),"/* bundle fixture */");
 const run=(ios,android)=>spawnSync(process.execPath,[path.resolve(__dirname,"../web-release.cjs")],{cwd:dir,env:{...process.env,TTC_IOS_BUILD_NUMBER:String(ios),TTC_ANDROID_VERSION_CODE:String(android)},encoding:"utf8"});
 const wrong=run(Number(build)-1,125005);
 assert.notEqual(wrong.status,0);assert(!fs.existsSync(path.join(web,"update-policy.json")));
 assert(!fs.readFileSync(html,"utf8").includes("ttc-release"));
 const result=run(Number(build),125005);assert.equal(result.status,0,result.stderr);
 const policy=JSON.parse(fs.readFileSync(path.join(web,"update-policy.json"),"utf8"));
 assert.equal(policy.latest,version);assert.equal(policy.releaseBuild,build);
 assert.equal(policy.nativeBuilds.ios,Number(build));assert.equal(policy.nativeBuilds.android,125005);
 const current=fs.readFileSync(html,"utf8"),marker=version+"-"+build;
 assert(current.includes('name="ttc-release" content="'+marker+'"'));
 assert(fs.readFileSync(path.join(web,"sw.js"),"utf8").includes("ttc-react-web-shell-"+build));
 fs.writeFileSync(html,current.replace(marker,"0.0.1-001"));
 assert.equal(run(Number(build),125005).status,0);
 const corrected=fs.readFileSync(html,"utf8");
 assert(corrected.includes('name="ttc-release" content="'+marker+'"'));
 assert.equal(corrected.match(/name="ttc-release"/g).length,1);
 console.log("PASS source-derived web version, service worker and update policy match; mismatched distribution counters rejected before stamping.");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
