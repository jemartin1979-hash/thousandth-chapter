"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"enhancementModel.js"),"utf8");
const names=["editionFormat","editionGroups","fullDate","upcomingReleases","nearReleases","recap","challengeProgress","searchCacheIdentity","issueMessage","preferencePatch"];
const m=vm.runInThisContext("(function(){"+source.replace(/export /g,"")+";return {"+names.join(",")+"}})()");
const b1={id:"a",title:"First",author:"A",isbn:"111",format:"Paperback",owned:true,pages:300,genres:["Fantasy"],published:"1999-02-01"};
const b2={id:"b",title:"First",author:"a",isbn:"222",format:"Hardcover",wishlist:true,pages:300,genres:["Fantasy"],published:"2026-12-31"};
const b3={id:"c",title:"Second",author:"B",format:"Audiobook",durationMinutes:120,genres:["Mystery"],wishlist:true,published:"2027-01-02"};
const b4={id:"d",title:"First",author:"B",format:"Paperback",wishlist:true,published:"2026-12"};
const b5={id:"e",title:"First",author:"",sourceId:"other",wishlist:true,published:"2026-12-30"};
assert.deepEqual(m.editionGroups([b1,b3,b2,b4,b5]).map(g=>g.books.map(b=>b.id)),[["a","b"],["c"],["d"],["e"]]);
const sparrow={title:"Sparrow",author:"L.J. Shen",format:"Paperback",referenceSource:"TTC Catalog"};
const loaded=m.editionGroups([sparrow,...Array.from({length:10},(_,i)=>({title:"Other "+i,author:"Other"})),
 {...sparrow,author:"Shen, L. J.",format:"Hardback",referenceSource:"Open Library"},
 {...sparrow,title:"SPARROW (eBook)",author:"LJ Shen",format:"Kindle eBook",referenceSource:"Other"},
 {...sparrow,author:"Other Writer"}, {...sparrow,title:"Sparrow 2"}, {...sparrow,author:"Unknown"}, {...sparrow,author:"Unknown"}]);
assert.equal(loaded.length,15);
assert.deepEqual(loaded[0].books.map(m.editionFormat),["Paperback","Hardcover","eBook"]);
assert.equal(loaded[0].books[1].referenceSource,"Open Library");
assert.equal(loaded[0].books[1].format,"Hardback");
assert.equal(m.fullDate("2026-02-29"),"");assert.equal(m.fullDate("2024-02-29"),"2024-02-29");assert.equal(m.fullDate("2026-12"),"");
assert.deepEqual(m.upcomingReleases([b1,b2,b3,b4,b5],"2026-12-25").map(b=>b.id),["b","c"]);
assert.deepEqual(m.nearReleases([b1,b2,b3,b4,b5],"2026-12-25").map(b=>b.id),["b"]);
const rows=[{book:b1},{book:b1},{book:b3}];
const genres=b=>b.genres||[],media=b=>b.format==="Audiobook"?"audio":"physical";
assert.deepEqual(m.recap(rows,genres,media),{completed:3,pages:600,minutes:120,author:"A",genre:"Fantasy"});
assert.deepEqual(m.challengeProgress(rows,[b1,b2,b3],{seriesSets:[{kind:"series",contentsConfirmed:true,members:[{bookId:"a"},{bookId:"c"}]},{kind:"series",contentsConfirmed:false,members:[{bookId:"a"}]}]},genres,1990),{Genres:2,Authors:2,Decade:1,"Owned Books":1,Series:1});
const searchSource=fs.readFileSync(path.join(__dirname,"search.js"),"utf8"),cacheIdentity=vm.runInThisContext("("+searchSource.match(/export const searchCacheIdentity=(.+);/)[1]+")");
assert.equal(cacheIdentity("  Danielle   STEEL  "),cacheIdentity("danielle steel"));
assert.notEqual(cacheIdentity("a-b"),cacheIdentity("a b"));
assert.notEqual(m.searchCacheIdentity("a-b"),m.searchCacheIdentity("a b"));
const issue=m.issueMessage("Missing Book",{page:"Add Book",suggestedDetails:"private query"},"","A book was missing","Test Phone · 18");
assert.equal(issue.includes("private query"),false);assert(issue.includes("Test Phone · 18"));
assert(m.issueMessage("Missing Book",{page:"Add Book"},"user-approved query","A book was missing").includes("user-approved query"));
assert(m.issueMessage("Incorrect Details",{page:"p".repeat(100)},"d".repeat(450),"m".repeat(2150),"v".repeat(120)).length<=3000);
const prefsSource=fs.readFileSync(path.join(__dirname,"useEnhancementPrefs.js"),"utf8");
const pref=vm.runInThisContext("(function(){"+prefsSource.replace(/export /g,"")+";return {enhancementPrefs,enhancementPreferenceChanges,applyEnhancementPreferences}})()");
const settings={theme:"Lavender",goals:{2026:50}};
assert.equal(pref.enhancementPrefs(settings).quickAdd,undefined);
assert.deepEqual(pref.enhancementPreferenceChanges(settings,{quickAdd:false,guideDismissed:false,releaseReminders:false,challenges:{},challengeDecade:1990,releaseDismissed:""}),{});
assert.equal(pref.applyEnhancementPreferences(settings,{quickAdd:true,guideDismissed:true,releaseReminders:true,challenges:{2026:{Genres:5,Authors:10}},challengeDecade:1980}),true);
assert.equal(settings.quickAddEnabled,undefined);
assert.deepEqual(pref.enhancementPreferenceChanges({quickAddEnabled:true},{quickAdd:false}),{}, "Quick Add cannot trigger a cloud preference update");
assert.deepEqual(settings.readingChallengeTargets,{2026:{Genres:5,Authors:10}});
assert.equal(settings.theme,"Lavender");
assert.equal(pref.applyEnhancementPreferences(settings,{challenges:{2026:{Authors:10,Genres:5}},quickAdd:true}),false,"unchanged settings are not written even if key order differs");
assert.equal(pref.enhancementPrefs(structuredClone(settings)).guideDismissed,true,"a second device projects the synced account settings");
assert.deepEqual(pref.enhancementPreferenceChanges(settings,{releaseReminders:false}),{wishlistReleaseReminders:false});
assert.equal(pref.applyEnhancementPreferences(settings,{releaseDismissed:"2026-12-25"}),true);
assert.equal(pref.applyEnhancementPreferences(settings,{releaseDismissed:"2026-12-25"}),false);
assert.deepEqual(pref.enhancementPreferenceChanges(settings,{notASetting:true}),{});
for(const file of ["Enhancements.jsx","QuickAdd.jsx","useEnhancementPrefs.js"]){const text=fs.readFileSync(path.join(__dirname,file),"utf8");assert(!/firebaseFetch|pageReads|onSnapshot|setInterval|fetch\(/.test(text),file+" must not create background network activity");}
console.log("PASS edition retention and grouping, exact-date reminders, repeat readings, challenge eligibility, report privacy, cache-first cloud preferences, no-op preference updates and normalized cache identity");

// Local Quick Add persists instantly in memory with serialized writes. Rapid
// changes, a second device, and remount never touch the cloud adapter.
(async()=>{
 const {deviceQuickAdd}=require("../port/deviceQuickAdd");
 const makeFiles=()=>{const records=new Map();let reads=0,writes=0;return {records,counts:()=>({reads,writes}),read:async key=>{reads++;return records.get(key)??null},write:async(key,value)=>{writes++;records.set(key,value)}}};
 const a=makeFiles(),b=makeFiles(),first=deviceQuickAdd(a,"tester-1");
 await first.load(true);assert.equal(first.snapshot().enabled,true);
 assert.deepEqual(a.counts(),{reads:1,writes:1});
 const actions=[];for(let i=0;i<100;i++)actions.push(first.set(i%2===1));
 await Promise.all(actions);
 assert.equal(first.snapshot().enabled,true);assert.deepEqual(a.counts(),{reads:1,writes:1},"same-tick changes collapse to final local value");
 await first.set(false);assert.equal(a.records.get("ttc-device-quick-add-v1-tester-1"),"false");
 assert.equal(deviceQuickAdd(a,"tester-1"),first);
 await first.load(true);assert.equal(first.snapshot().enabled,false);
 assert.deepEqual(a.counts(),{reads:1,writes:2});
 const other=deviceQuickAdd(b,"tester-1");await other.load(true);assert.equal(other.snapshot().enabled,true);
 assert.equal(first.snapshot().enabled,false,"another device does not receive toggle changes");
 const secondAccount=deviceQuickAdd(a,"tester-2");await secondAccount.load(false);assert.equal(secondAccount.snapshot().enabled,false);
 await secondAccount.set(true);assert.equal(first.snapshot().enabled,false);
 const reopened=deviceQuickAdd({...a},"tester-1");await reopened.load(true);assert.equal(reopened.snapshot().enabled,false,"stored local value overrides legacy cloud on restart");
 let fail=true,local=null;
 const failing=deviceQuickAdd({read:async()=>null,write:async(_,v)=>{if(fail)throw Error("disk");local=v}},"tester-3");
 await failing.load(false);assert.equal(failing.snapshot().error,true);
 fail=false;await failing.set(true);assert.equal(failing.snapshot().error,false);assert.equal(local,"true");
 let unblock;
 const slowFiles={read:async()=>"false",write:async(_,v)=>{if(v==="true")await new Promise(r=>{unblock=r});slowFiles.last=v}};
 const slow=deviceQuickAdd(slowFiles,"tester-4");await slow.load(false);
 const one=slow.set(true);await Promise.resolve();await Promise.resolve();assert(unblock);
 const two=slow.set(false);assert.equal(slow.snapshot().enabled,false);unblock();await Promise.all([one,two]);assert.equal(slowFiles.last,"false");
 console.log("PASS Quick Add device-only preference, 100 rapid toggles, independent accounts and devices, persisted restart, bounded local writes and storage recovery");
})().catch(e=>{console.error(e);process.exitCode=1});
