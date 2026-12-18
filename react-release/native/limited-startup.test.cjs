const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{transformSync}=require("esbuild");
function load(file,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"js",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);return mod.exports;
}
const model={today:()=>"2026-12-17",prepareYear:()=>{}};
const rules=load("planRules.js",{"./model":model});
const plans=load("plans.js",{"./planRules":rules});
const key=(uid,archive)=>uid+":"+JSON.stringify(archive||null);
const {openLimited}=load("limitedStore.js",{"../port/firebaseTransport":{firebaseFetch:(...args)=>global.fetch(...args)},"./liveServices":{},"./palette":{DEFAULT_THEME:"Lavender"},"expo-crypto":{},"./model":model,
 "./upgrade":{limitedKey:key},"./owner":{},"./plans":plans,"./planRules":rules,"./transfers":{libraryCsv:()=>""}});
const account={uid:"fixture"},base={tier:"free",mobileLibrary:"free",canChangeBooks:true,canExportFullCollectionCsv:false,limits:rules.freeMobileLimits,archive:null,savedIsbnScans:0};
const disk=new Map([[key(account.uid,null),JSON.stringify({uid:account.uid,archive:null,state:{books:[{id:"a",title:"Cached free book"}],settings:{goals:{}},used:0,revision:1,languageSetupPending:false}})]]);
let reads=0,writes=0,remote=0,current=true;
const files={read:async k=>{reads++;return disk.get(k)??null},write:async(k,v)=>{writes++;disk.set(k,v)}};
(async()=>{
 const repo=await openLimited({account,plan:base,files,valid:()=>current,cacheOnly:true,page:async()=>{remote++;throw Error("Unexpected remote")},scanService:{claim:async()=>{remote++}}});
 assert.equal(repo.snapshot().books[0].title,"Cached free book");assert.equal(reads,1);assert.equal(remote,0);assert.equal(writes,0);
 await assert.rejects(repo.edit(1,d=>d.books=[]),/Reconnect/);await assert.rejects(repo.exportCsv(),/Reconnect/);
 await repo.syncStartup({...base,savedIsbnScans:2});assert.equal(repo.snapshot().used,2);assert.equal(writes,1);assert.equal(remote,0);
 current=false;assert.throws(()=>repo.snapshot(),/access ended/);repo.close();
 current=true;disk.clear();await assert.rejects(openLimited({account,plan:base,files,valid:()=>current,cacheOnly:true,page:async()=>{remote++}}),/No safe local/);
 assert.equal(remote,0);assert.equal(writes,1);
 const archive={plan:"annual",endedAtMs:Date.now()-1000};
 const annual={...base,mobileLibrary:"annual-read-only",archive,canChangeBooks:false,canExportFullCollectionCsv:true};
 disk.set(key(account.uid,archive),JSON.stringify({uid:account.uid,archive,state:{books:[{id:"annual",title:"Cached retained book"}],settings:{goals:{}},used:0,revision:1}}));
 const retained=await openLimited({account,plan:annual,files,valid:()=>current,cacheOnly:true,page:async()=>{remote++;throw Error("Unexpected remote")}});
 assert.equal(retained.snapshot().books[0].title,"Cached retained book");assert.equal(remote,0);
 await assert.rejects(retained.exportCsv(),/Reconnect/);
 await retained.syncStartup(annual);await assert.rejects(retained.edit(1,d=>d.books=[]),/read-only/);assert.equal(remote,0);retained.close();
 console.log("PASS cached annual archive remains read-only, exports gated before access confirmation");
 console.log("PASS cached Free library opens without cloud or writes, mutations/export gated, server scan count reconciled, missing cache and switched account fail closed");
})().catch(e=>{console.error(e);process.exitCode=1});
