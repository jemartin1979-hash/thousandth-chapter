"use strict";
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,".."),manifest=path.join(root,"package.json"),original=fs.readFileSync(manifest,"utf8");
if(process.env.CI!=="1")throw Error("Build the private dashboard in isolated CI checkout.");
try{
 const pkg=JSON.parse(original);pkg.main="admin/index.js";fs.writeFileSync(manifest,JSON.stringify(pkg,null,2)+"\n");
 const result=spawnSync("npx",["expo","export","--platform","web","--max-workers","2","--output-dir","admin-dist"],{cwd:root,stdio:"inherit",env:{...process.env,NODE_ENV:"production",EXPO_PUBLIC_TTC_RELEASE_CHANNEL:"beta",TTC_RELEASE_PLATFORM:"web"}});
 if(result.status!==0)throw Error("Private console export failed.");
}finally{fs.writeFileSync(manifest,original)}
