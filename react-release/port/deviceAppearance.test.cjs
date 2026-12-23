const assert=require("node:assert/strict");
const {attachAppearance,readDeviceTheme,prefetchAppearance}=require("./deviceAppearance");
(async()=>{
 const db=new Map(),files={read:key=>db.get(key)??null,write:(key,value)=>db.set(key,value)};
 const raw={settings:{theme:"Classic",homeRows:[{source:"old",kind:"recent"}],ownershipGoal:1000},books:[],revision:1};
 let cloudWrites=0;
 const repo={snapshot:()=>structuredClone(raw),edit:async(rev,fn)=>{assert.equal(rev,raw.revision);const before=structuredClone(raw.settings);fn(raw);if(!require("node:util").isDeepStrictEqual(before,raw.settings))cloudWrites++;raw.revision++;return structuredClone(raw);}};
 const r=await attachAppearance(repo,{files,uid:"first"});
 assert.equal(r.snapshot().settings.theme,"Lavender");
 assert.equal(r.snapshot().settings.homeRows,undefined);
 await r.edit(1,d=>{d.settings.theme="Ocean";d.settings.homeRows=[{source:"a".repeat(64),kind:"recent"}];d.settings.rankScale="total";d.settings.showLibraryMemories=false});
 assert.equal(cloudWrites,0);assert.equal(raw.settings.theme,"Classic");assert.equal((await readDeviceTheme(files)).theme,"Ocean");
 const b=await attachAppearance(repo,{files,uid:"second"});
 assert.equal(b.snapshot().settings.theme,"Ocean");assert.equal(b.snapshot().settings.homeRows,undefined);
 const a=await attachAppearance(repo,{files,uid:"first"});
 assert.equal(a.snapshot().settings.rankScale,"total");assert.equal(a.snapshot().settings.showLibraryMemories,false);assert.equal(raw.settings.showLibraryMemories,undefined);assert.equal(b.snapshot().settings.showLibraryMemories,undefined);assert.equal(a.snapshot().settings.homeRows[0].source,"a".repeat(64));
 await a.edit(2,d=>{d.settings.ownershipGoal=2000});
 assert.equal(cloudWrites,1);assert.equal(raw.settings.ownershipGoal,2000);
 const upgrade=await attachAppearance(repo,{files:{read:k=>null,write:()=>{}},uid:"upgrade",prior:{theme:"Berry",homeTiles:["read"],ownershipGoal:500}});
 assert.equal(upgrade.snapshot().settings.theme,"Berry");assert.deepEqual(upgrade.snapshot().settings.homeTiles,["read"]);assert.equal(upgrade.snapshot().settings.ownershipGoal,2000);
 let localReads=0,snapshots=0,first;
 const counted={read:key=>{localReads++;return files.read(key)},write:files.write};
 const initial={...structuredClone(raw),books:Array.from({length:864},(_,i)=>({id:String(i),title:"Fixture "+i}))};
 const preloaded=prefetchAppearance(counted,"first");
 await attachAppearance({...repo,snapshot:()=>{snapshots++;return structuredClone(raw)}},{files:counted,uid:"first",prior:initial.settings,preloaded,initialSnapshot:initial,onInitial:v=>{first=v}});
 assert.equal(localReads,2);assert.equal(snapshots,0);assert.equal(first.books,initial.books);assert.equal(first.settings.rankScale,"total");
 // A prefetched layout is not usable by another account, even if a prior
 // promise resolves after a switch. Its current account reads its own layout.
 const other=await attachAppearance(repo,{files:counted,uid:"second",preloaded});
 assert.equal(localReads,4);assert.equal(other.snapshot().settings.rankScale,undefined);
 console.log("PASS device appearance defaults, persisted signed-out theme, no appearance cloud write, account isolation, local upgrade and cloud goal preservation");
})().catch(e=>{console.error(e);process.exitCode=1});
