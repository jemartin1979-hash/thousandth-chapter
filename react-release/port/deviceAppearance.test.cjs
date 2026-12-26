const assert=require("node:assert/strict");
const {attachAppearance,readDeviceTheme,prefetchAppearance}=require("./deviceAppearance");
const deepEqual=require("node:util").isDeepStrictEqual;
function storage(initial={}){
 const db=new Map(Object.entries(initial));let reads=0,writes=0;
 return {db,read:key=>{reads++;return db.get(key)??null},write:(key,value)=>{writes++;db.set(key,value)},counts:()=>({reads,writes})};
}
function account(settings){
 const raw={settings:structuredClone(settings),books:[],revision:1};let writes=0,reads=0;
 const repo={snapshot:()=>structuredClone(raw),refreshCloud:async()=>{reads++;return structuredClone(raw)},
  edit:async(rev,fn)=>{assert.equal(rev,raw.revision);const before=structuredClone(raw.settings);fn(raw);if(!deepEqual(before,raw.settings))writes++;raw.revision++;return structuredClone(raw)}};
 return {raw,repo,counts:()=>({writes,reads})};
}
(async()=>{
 const user=account({theme:"Classic",homeRows:[{source:"old",kind:"recent"}],ownershipGoal:1000});
 const first=storage({"ttc-device-theme-v1":JSON.stringify({theme:"Ocean"}),"ttc-device-layout-v1-first":JSON.stringify({homeRows:[{source:"a".repeat(64),kind:"recent"}],rankScale:"total",showLibraryMemories:false})});
 const second=storage({"ttc-device-theme-v1":JSON.stringify({theme:"Midnight"}),"ttc-device-layout-v1-first":JSON.stringify({homeRows:[{source:"own",kind:"reading"}]})});
 const r=await attachAppearance(user.repo,{files:first,uid:"first"});
 assert.equal(r.snapshot().settings.theme,"Ocean");
 assert.equal(r.snapshot().settings.rankScale,"total");
 assert.equal(r.hasLegacyAppearance,true);
 assert.deepEqual(user.counts(),{writes:0,reads:0},"no automatic cloud migration");
 await r.edit(r.snapshot().revision,d=>{d.settings.ownershipGoal=2000});
 assert.equal(user.raw.settings.theme,"Classic");
 assert.equal(user.raw.settings.rankScale,undefined);
 assert.equal(user.raw.settings.appearanceSyncVersion,undefined);
 assert.deepEqual(user.counts(),{writes:1,reads:0},"unrelated save does not migrate appearance");
 await r.edit(r.snapshot().revision,d=>{d.settings.bookSliderDisplay="cover";d.settings.homeRows=[{source:"a".repeat(64),kind:"recent"}]});
 assert.equal(user.raw.settings.appearanceSyncVersion,1);
 assert.equal(user.raw.settings.theme,"Ocean");
 assert.equal(user.raw.settings.rankScale,"total");
 assert.equal(user.raw.settings.showLibraryMemories,false);
 assert.equal(user.raw.settings.bookSliderDisplay,"cover");
 assert.deepEqual(user.counts(),{writes:2,reads:0},"adopt legacy layout and changes in one existing settings write");
 const other=await attachAppearance(user.repo,{files:second,uid:"first"});
 assert.equal(other.snapshot().settings.theme,"Ocean");
 assert.deepEqual(other.snapshot().settings.homeRows,user.raw.settings.homeRows);
 assert.equal(other.snapshot().settings.showLibraryMemories,false);
 assert.equal((await readDeviceTheme(second)).theme,"Ocean");
 assert.deepEqual(user.counts(),{writes:2,reads:0},"second device uses cached account settings without a write or new read");
 await other.edit(other.snapshot().revision,d=>{d.settings.theme="Berry";d.settings.homeRows=[{source:"own",kind:"recent"}]});
 const view=await r.refreshCloud();
 assert.equal(view.settings.theme,"Berry");
 assert.deepEqual(view.settings.homeRows,[{source:"own",kind:"recent"}]);
 assert.equal((await readDeviceTheme(first)).theme,"Berry");
 assert.deepEqual(user.counts(),{writes:3,reads:1});
 await r.edit(r.snapshot().revision,d=>{d.settings.theme="Berry"});
 assert.equal(user.counts().writes,3,"unchanged appearance does not upload");
 // The user's choice to use their previous cloud layout must not adopt
 // the unrelated local layout. Another account never receives these rows.
 const separate=account({theme:"Classic",homeTiles:["read"],ownershipGoal:500});
 const another=await attachAppearance(separate.repo,{files:first,uid:"second",prior:{theme:"Berry"}});
 assert.equal(another.snapshot().settings.theme,"Classic");
 assert.deepEqual(another.snapshot().settings.homeTiles,["read"]);
 assert.equal(another.snapshot().settings.rankScale,undefined);
 assert.equal(another.hasLegacyAppearance,false);
 const legacy=await attachAppearance(separate.repo,{files:first,uid:"first"});
 await legacy.edit(legacy.snapshot().revision,d=>legacy.chooseSharedAppearance(d,true));
 assert.equal(separate.raw.settings.theme,"Classic");
 assert.deepEqual(separate.raw.settings.homeTiles,["read"]);
 assert.equal(separate.raw.settings.homeRows,undefined);
 assert.equal(separate.raw.settings.appearanceSyncVersion,1);
 assert.deepEqual(separate.counts(),{writes:1,reads:0});
 // Legacy migration is offered only on an intentional action. Explicit
 // adoption works even when the user isn't changing individual controls.
 const choose=account({theme:"Classic"});
 const legacy2=await attachAppearance(choose.repo,{files:first,uid:"first"});
 await legacy2.edit(legacy2.snapshot().revision,d=>legacy2.chooseSharedAppearance(d,false));
 assert.equal(choose.raw.settings.appearanceSyncVersion,1);assert.equal(choose.raw.settings.rankScale,"total");
 assert.equal(choose.counts().writes,1);
 // Free retains its local starter themes; never uploads appearance.
 const local=account({theme:"Classic",homeRows:[{source:"own",kind:"recent"}]});
 const free=await attachAppearance({...local.repo,mode:"free"},{files:storage(),uid:"free"});
 await free.edit(free.snapshot().revision,d=>{d.settings.theme="Lavender"});
 assert.equal(local.raw.settings.theme,"Classic");assert.equal(local.counts().writes,0);
 // Existing prefetched startup snapshot does not re-read or copy books.
 let snapshots=0,initialView;
 const initial={...structuredClone(user.raw),books:Array.from({length:864},(_,i)=>({id:String(i),title:"Fixture "+i}))};
 const readsBefore=first.counts().reads,preloaded=prefetchAppearance(first,"first");
 await attachAppearance({...user.repo,snapshot:()=>{snapshots++;return structuredClone(user.raw)}},{files:first,uid:"first",preloaded,initialSnapshot:initial,onInitial:v=>{initialView=v}});
 assert.equal(first.counts().reads-readsBefore,2);assert.equal(snapshots,0);assert.equal(initialView.books,initial.books);
 // A corrupt local appearance cache must not block a signed-in cloud library.
 const corrupt=await attachAppearance(separate.repo,{files:storage({"ttc-device-layout-v1-first":"{broken"}),uid:"first"});
 assert.equal(corrupt.snapshot().settings.theme,"Classic");
 console.log("PASS cached cloud appearance, account isolation, explicit one-write legacy migration, unrelated and unchanged saves, Free isolation, prefetched startup and corrupt cache handling");
})().catch(e=>{console.error(e);process.exitCode=1});
