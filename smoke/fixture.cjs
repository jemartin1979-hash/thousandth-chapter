const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {buildPage,validateLegacy}=require('../react-release/native/legacyRead');
const uid="fixture_uid",other="other_fixture",archive={plan:"monthly",endedAtMs:1000};
const free={revision:4,settings:{libraryName:"Fixture"},books:[{id:"b",title:"Old"}],used:1,staged:{books:[{id:"b",title:"New"}],settings:{}}};
const archived={revision:2,books:[{id:"retained"}],settings:{}};
const pending=[{id:"pending"}],drafts={draft:{changes:{title:"Updated"}}};
const records={
 ["offline-v1:"+uid]:{pending,draftsV122:drafts,snapshot:{books:[{id:"irrelevant"}]}},
 ["free-library-v1:"+uid]:free,["free-library-v1:"+other]:{books:[{id:"foreign"}]},
 ["mobile-mode-v1:"+uid]:{mode:"free",archive},
 ["retained-v1:"+JSON.stringify([uid,archive.plan,archive.endedAtMs])]:archived
};
if(process.argv[2]==="make"){
 const output=process.argv[3];fs.mkdirSync(output,{recursive:true});
 const script=`function send(s){if(window.TTCLegacyResult)window.TTCLegacyResult.complete(s);else window.webkit.messageHandlers.ttcLegacyResult.postMessage(s)};
 const r=indexedDB.open("thousandth-chapter",1);
 r.onerror=()=>send(JSON.stringify({seed:false}));
 r.onupgradeneeded=()=>r.result.createObjectStore("state");
 r.onsuccess=()=>{const tx=r.result.transaction("state","readwrite");
  for(const [key,value] of Object.entries(${JSON.stringify(records)}))tx.objectStore("state").put(value,key);
  tx.onabort=()=>send(JSON.stringify({seed:false}));tx.oncomplete=()=>{r.result.close();send(JSON.stringify({seed:true}));};};
 `;
 fs.writeFileSync(path.join(output,"seed.html"),'<!doctype html><html><head><meta charset="utf-8"></head><body><script>'+script+'</script></body></html>');
 fs.writeFileSync(path.join(output,"recover.html"),buildPage(uid,archive));
}else{
 const value=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
 if(process.argv[2]==="seed"){assert.deepEqual(value,{seed:true});console.log("Fixture persisted successfully");}
 else{assert.equal(value.ok,true);const v=validateLegacy(value.value,uid);
  assert.deepEqual(v.free,free);assert.deepEqual(v.archive,archived);assert.deepEqual(v.priorArchive,archived);assert.deepEqual(v.pending,pending);assert.deepEqual(v.drafts,drafts);assert(!JSON.stringify(v).includes("foreign"));assert(!JSON.stringify(v).includes("irrelevant")); console.log("PASS installed legacy-to-native WebView upgrade retained fixture Free books, preferences, scan receipt, pending edits and archive; other UID excluded");}
}
