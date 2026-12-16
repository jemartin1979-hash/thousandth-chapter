const fs=require("node:fs");
const path=require("node:path");
const gates=JSON.parse(fs.readFileSync(path.join(__dirname,"../release-gate.json"),"utf8"));
const pending=Object.entries(gates.required).filter(([,verified])=>verified!==true).map(([name])=>name);
if(gates.status!=="approved-for-beta-distribution"||pending.length){
 console.error("TTC Build "+gates.build+" is NOT cleared for tester distribution. Unverified gates:\n"+pending.map(x=>" - "+x).join("\n"));
 process.exitCode=1;
}else console.log("TTC Build "+gates.build+" release readiness recorded. The release host must also verify artifact identity and signature.");
