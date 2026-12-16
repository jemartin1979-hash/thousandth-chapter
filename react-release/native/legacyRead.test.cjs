const assert=require('node:assert/strict'),{readLegacyState,buildPage,validateLegacy}=require("./legacyRead");
const uid="fixture_uid",other="other_fixture";
function dbFixture(data){
 let pending=0,closed=0,writes=0;
 const db={objectStoreNames:{contains:n=>n==="state"},close:()=>closed++,transaction:(name,mode)=>{
  assert.equal(name,"state");assert.equal(mode,"readonly");
  const tx={abort(){tx.onabort?.()},objectStore:()=>({get(key){
   pending++;const r={};queueMicrotask(()=>{r.result=data[key];r.onsuccess?.();if(!--pending)queueMicrotask(()=>tx.oncomplete?.())});return r;
  },put(){writes++;throw Error("No writes")}})};return tx;
 }};
 return {idb:{open:name=>{assert.equal(name,"thousandth-chapter");const r={result:db};queueMicrotask(()=>r.onsuccess?.());return r}},verify(){assert.equal(closed,1);assert.equal(writes,0)}}
}
(async()=>{
 const free={revision:4,settings:{libraryName:"Fixture"},books:[{id:"b",title:"Old"}],used:1,staged:{books:[{id:"b",title:"New"}],settings:{}}};
 const archived={revision:2,books:[{id:"retained"}],settings:{}};
 const archive={plan:"monthly",endedAtMs:1000};
 const f=dbFixture({["offline-v1:"+uid]:{pending:[{id:"pending"}],draftsV122:{draft:{changes:{title:"Updated"}}},snapshot:{books:[{id:"irrelevant"}]}},["free-library-v1:"+uid]:free,["free-library-v1:"+other]:{books:[{id:"foreign"}]},["mobile-mode-v1:"+uid]:{mode:"free",archive},["retained-v1:"+JSON.stringify([uid,archive.plan,archive.endedAtMs])]:archived});
 const v=validateLegacy(await readLegacyState(f.idb,uid,archive),uid);f.verify();
 assert.deepEqual(v.pending,[{id:"pending"}]);assert.deepEqual(v.free,free);assert.deepEqual(v.archive,archived);assert.deepEqual(v.priorArchive,archived);assert.equal(JSON.stringify(v).includes("foreign"),false);assert.equal(JSON.stringify(v).includes("irrelevant"),false);
 assert.throws(()=>validateLegacy(v,other));assert.throws(()=>validateLegacy({...v,pending:[{id:"x"},{id:"x"}]},uid));
 const none={open:()=>{const r={transaction:{abort(){queueMicrotask(()=>r.onerror?.())}}};queueMicrotask(()=>r.onupgradeneeded());return r}};
 assert.equal((await readLegacyState(none,uid,null)).free,null);
 assert.match(buildPage(uid,archive),/connect-src 'none'/);
 assert.ok(buildPage(uid,archive).includes("offline-v1:"));
 assert.equal(require("./legacyScript.json"),readLegacyState.toString());
 console.log("PASS legacy recovery source scope, old pending edits and staged scans, archived record, empty device, no write transactions, and injected script parity");
})().catch(e=>{console.error(e);process.exitCode=1});
