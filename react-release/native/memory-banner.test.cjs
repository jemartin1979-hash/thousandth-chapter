"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks={}){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const api=load("memoryDismissal.js");
const source=fs.readFileSync(path.join(__dirname,"Reading.jsx"),"utf8");
assert(source.includes("before={<>{memory&&account?.uid&&<MemoryBanner"),"Memory banner must precede saved Home layout");
assert(!source.includes('key="summary:memories"'),"Old custom layout must not append the banner at the bottom");
(async()=>{
 const db=new Map();let reads=0,writes=0;
 const storage={getItem:async k=>{reads++;return db.get(k)||null},setItem:async(k,v)=>{writes++;db.set(k,v)}};
 const state=api.createMemoryDismissals(storage);
 assert.equal(state.peek("reader"),undefined);
 await Promise.all([state.read("reader"),state.read("reader")]);assert.equal(reads,1);assert.equal(state.peek("reader"),"");
 assert(await state.dismiss("reader","2026-12-24"));assert.equal(writes,1);
 assert.equal(await state.read("reader"),"2026-12-24");assert.equal(reads,1);
 assert.equal(await state.read("other"),"");assert.equal(reads,2);
 const remounted=api.createMemoryDismissals(storage);assert.equal(await remounted.read("reader"),"2026-12-24");
 const broken=api.createMemoryDismissals({getItem:async()=>{throw Error("unavailable")},setItem:async()=>{throw Error("unavailable")}});
 assert.equal(await broken.read("r"),"");assert.equal(await broken.dismiss("r","2026-12-24"),false);assert.equal(broken.peek("r"),"2026-12-24");
 let resolve;const slow=api.createMemoryDismissals({getItem:()=>new Promise(r=>resolve=r),setItem:async()=>{}});
 const pending=slow.read("r");await Promise.resolve();await slow.dismiss("r","2026-12-24");resolve(null);await pending;assert.equal(slow.peek("r"),"2026-12-24");
 const {MemoryBanner}=load("MemoryBanner.jsx",{"react":React,"@react-native-async-storage/async-storage":storage,"./LibraryMemories":{HomeMemory:"HomeMemory"},"./memoryDismissal":api});
 let tree,opened=0;const draw=(day,uid="reader")=>React.createElement(MemoryBanner,{day,uid,memory:{book:{id:"x"}},open:()=>opened++});
 await act(async()=>{tree=renderer.create(draw("2026-12-24"))});assert.equal(tree.root.findAllByType("HomeMemory").length,0);
 await act(async()=>tree.update(draw("2026-12-25")));const banner=tree.root.findByType("HomeMemory");await act(async()=>banner.props.open());assert.equal(opened,1);
 await act(async()=>banner.props.dismiss());assert.equal(tree.root.findAllByType("HomeMemory").length,0);
 await act(async()=>tree.update(draw("2026-12-25","other")));assert.equal(tree.root.findAllByType("HomeMemory").length,1);
 await act(async()=>tree.unmount());
 console.log("PASS pinned Home memory, account-scoped daily dismissal, no cloud calls, no repeat reads, delayed and failed local storage, next-day restoration");
})().catch(e=>{console.error(e);process.exitCode=1});
