const assert=require("node:assert/strict"),esbuild=require("esbuild");
function load(name){
 const code=esbuild.buildSync({entryPoints:["native/"+name],bundle:true,packages:"external",platform:"node",write:false}).outputFiles[0].text;
 const m={exports:{}};
 new Function("require","module","exports",code)(n=>n==="react-native"?{Platform:{OS:"android"}}:n==="expo-crypto"?{randomUUID:()=>"00000000-0000-0000-0000-000000000001"}:require(n),m,m.exports);
 return m.exports;
}
(async()=>{
 const {openLimited}=load("limitedStore.js"),{freeMobileLimits}=load("planRules.js");
 const plan={tier:"free",mobileLibrary:"free",canChangeBooks:true,limits:freeMobileLimits,savedIsbnScans:2};
 const account={uid:"migration_fixture",emailVerified:true};
 const filesStore=new Map();
 const files={read:async k=>filesStore.get(k)??null,write:async(k,v)=>filesStore.set(k,v)};
 let claimed=[],fail=false,blocked=false;
 const receipt="a".repeat(32),nextReceipt="b".repeat(32);
 const scanService={receipt:()=>nextReceipt,claim:async r=>{claimed.push(r);if(fail)throw Error("network");return{savedIsbnScans:r===receipt?2:3}}};
 const legacySeed={books:[{id:"old",title:"One",author:"Author",isbn:"9780306406157"}],settings:{libraryName:"Legacy Library",theme:"Lavender",goals:{}},revision:8,used:1,languageSetupPending:false,receipt,staged:{books:[{id:"old",title:"One",author:"Author",isbn:"9780306406157"},{id:"oldstaged",title:"Saved on old phone",isbn:"9780593405741"}],settings:{libraryName:"Legacy Library",theme:"Lavender",goals:{}}}};
 const open=(overrides={})=>openLimited({account,plan,valid:()=>!blocked,files,legacySeed,scanService,page:()=>{throw Error("Free library must never read Premium records")},...overrides});
 let repo=await open();
 assert.equal(repo.snapshot().settings.libraryName,"Legacy Library");
 assert.equal(repo.snapshot().settings.theme,"Lavender");
 assert.deepEqual(repo.snapshot().books.map(b=>b.id),["old","oldstaged"]);
 assert.equal(repo.snapshot().used,2);assert.deepEqual(claimed,[receipt]);
 let snap=await repo.edit(repo.snapshot().revision,d=>{d.books.push({id:"manual",title:"Manual"})});
 assert.equal(snap.books.length,3);assert.deepEqual(claimed,[receipt]);
 fail=true;await assert.rejects(repo.edit(snap.revision,d=>{d.books.push({id:"scan",title:"Scan",isbn:"9780140449136"})},"scan"),/network/);
 assert.equal(repo.pendingSave().kind,"local-scan");assert.equal(repo.snapshot().books.length,3);
 await assert.rejects(repo.edit(repo.snapshot().revision,()=>{}),/earlier saved scan/);
 repo.close();
 fail=false;repo=await open();
 assert.equal(repo.snapshot().used,3);assert.equal(repo.snapshot().books.length,4);assert.deepEqual(claimed,[receipt,nextReceipt,nextReceipt]);assert.equal(repo.pendingSave(),null);
 const count=filesStore.size;repo.close();repo=await open();assert.equal(repo.snapshot().books.length,4);assert.equal(filesStore.size,count);repo.close();
 const second=await open({account:{uid:"different_account",emailVerified:true},legacySeed:null});
 assert.equal(second.snapshot().books.length,0);assert.equal(second.snapshot().settings.theme,"Lavender");second.close();
 blocked=true;await assert.rejects(open(),/access ended/);
 console.log("PASS Free legacy migration preserves books and preferences, reconciles staged receipt, manual edits avoid cloud calls, idempotent failed scan retry, restart and account isolation");
})().catch(e=>{console.error(e);process.exitCode=1});
