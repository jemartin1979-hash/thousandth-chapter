const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {expo}=require("../app.json");
const version=expo.version,build=String(Number(expo.ios.buildNumber)).padStart(3,"0");
// The native label is embedded in Android's About screen as well as the web marker.
assert.equal(String(expo.android.versionCode),String(expo.ios.buildNumber),"Embedded release labels must match");
if(process.env.TTC_EXPECTED_RELEASE_VERSION && process.env.TTC_IOS_BUILD_NUMBER){
 assert.equal(version,process.env.TTC_EXPECTED_RELEASE_VERSION);
 assert.equal(Number(build),Number(process.env.TTC_IOS_BUILD_NUMBER),"Refuse to stage a stale embedded build");
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ttc-web-release-test-"));
try {
 const web=path.join(dir,"web-dist"),entry=path.join(web,"_expo/static/js/web");
 fs.mkdirSync(entry,{recursive:true});
 const font=path.join(web,"assets/node_modules/@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.abcdef1234.ttf");
 fs.mkdirSync(path.dirname(font),{recursive:true});fs.writeFileSync(font,"font fixture");
 const hosting=require("../firebase.json").hosting;
 assert(!hosting.ignore.includes("**/node_modules/**"),"Expo font assets must not be excluded from Hosting");
 const html=path.join(web,"index.html");
 fs.writeFileSync(html,"<html><head></head><body></body></html>");
 fs.writeFileSync(path.join(entry,"entry.js"),"/* bundle fixture */");
 const run=(ios,android,classification="optional")=>spawnSync(process.execPath,[path.resolve(__dirname,"../web-release.cjs")],{cwd:dir,env:{...process.env,TTC_IOS_BUILD_NUMBER:String(ios),TTC_ANDROID_VERSION_CODE:String(android),TTC_UPDATE_CLASSIFICATION:classification},encoding:"utf8"});
 const wrong=run(Number(build)-1,125005);
 assert.notEqual(wrong.status,0);assert(!fs.existsSync(path.join(web,"update-policy.json")));
 assert(!fs.readFileSync(html,"utf8").includes("ttc-release"));
 assert.notEqual(run(Number(build),125005,"").status,0);
 assert.notEqual(run(Number(build),125005,"required").status,0);
 assert(!fs.existsSync(path.join(web,"update-policy.json")));
 const result=run(Number(build),125005,"recommended");assert.equal(result.status,0,result.stderr);
 const policy=JSON.parse(fs.readFileSync(path.join(web,"update-policy.json"),"utf8"));
 assert.equal(policy.updateClassification,"recommended");assert.equal(policy.latest,version);assert.equal(policy.releaseBuild,build);
 assert.equal(policy.nativeBuilds.ios,Number(build));assert.equal(policy.nativeBuilds.android,125005);
 const current=fs.readFileSync(html,"utf8"),marker=version+"-"+build;
 assert(current.includes('name="ttc-release" content="'+marker+'"'));
 assert(current.includes('data-ttc-brand-font href="/assets/node_modules/%40expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.abcdef1234.ttf"'));
 const sw=fs.readFileSync(path.join(web,"sw.js"),"utf8");
 assert(sw.includes("ttc-react-web-shell-"+build));
 const precached=JSON.parse(sw.match(/const ASSETS=new Set\((\[[^;]*\])\);/)[1]);
 assert(!precached.some(p=>p.startsWith("/ocr/")),"OCR assets must not be fetched during startup/service worker install");
 assert(sw.includes('ttc-local-ocr-7.0.0'),"selected image OCR assets are cached separately on demand");
 for(const asset of ["tesseract.min.js","worker.min.js","tesseract-core-lstm.wasm.js","eng.traineddata.gz"]){
  const p=path.join(web,"ocr/tesseract-7.0.0",asset);assert(fs.statSync(p).size>1000,"Missing packaged local OCR asset "+asset);
 }
 fs.writeFileSync(html,current.replace(marker,"0.0.1-001"));
 assert.equal(run(Number(build),125005,"optional").status,0);
 assert.equal(JSON.parse(fs.readFileSync(path.join(web,"update-policy.json"),"utf8")).updateClassification,"optional");
 const corrected=fs.readFileSync(html,"utf8");
 assert(corrected.includes('name="ttc-release" content="'+marker+'"'));
 assert.equal(corrected.match(/name="ttc-release"/g).length,1);
 assert.equal(corrected.match(/data-ttc-brand-font/g).length,1);
 console.log("PASS source-derived web version, service worker and update policy match; mismatched distribution counters rejected before stamping.");
}finally{fs.rmSync(dir,{recursive:true,force:true});}

// Exercise the SVG selector chain after the domutils security update.
{
 const css=require("css-select"),{Element}=require("domhandler");
 const e=new Element("path",{class:"a"}),root=new Element("svg",{},[e]);
 e.parent=root;
 assert.equal(css.selectOne("svg > path.a",root),e);
 assert.equal(css.default("svg > path.b",root).length,0);
}
