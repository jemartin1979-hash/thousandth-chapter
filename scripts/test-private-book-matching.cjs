"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {identity,editionKey,confidence}=require("../functions-push/match-confidence");
const {indexSavedBook,matchingEvent,service,keys}=require("../functions-push/private-book-matching");
const {resolveSubscriptionAccess}=require("../functions/subscription-access");
const original={isbn:"9780553535945",title:"Example Book",author:"Example Author",format:"Hardcover",language:"English"};
const a=identity(original),c=identity({...original,title:"Example  Book",author:"example author"});
assert.equal(confidence(a,c),100);assert.equal(editionKey(a),editionKey(c));
assert.equal(confidence(a,identity({...original,format:"Paperback"})),75);
assert.equal(confidence(a,identity({...original,isbn:""})),80);
assert.equal(confidence(a,identity({...original,title:"Other book"})),55);
assert.equal(confidence(a,identity({...original,isbn:"9780553535946"})),80);
assert.equal(confidence(a,identity({...original,language:"French"})),75);
assert.equal(confidence(identity({asin:"B08V8877BY",title:"Example Book",author:"Example Author",format:"Audiobook"}),identity({asin:"B08V8877BY",title:"Example Book",author:"Example Author",format:"Audiobook"})),100);
const rows=new Map(),writes=[],reads=[];
const snapshot=p=>({id:p.split("/").at(-1),ref:ref(p),exists:rows.has(p),data:()=>rows.get(p)});
function ref(p){return {path:p,get:async()=>{reads.push(p);return snapshot(p)}}}
function collection(base){
 const query=(field,op,value,max=Infinity)=>({limit:n=>query(field,op,value,n),get:async()=>({docs:[...rows].filter(([p,v])=>p.startsWith(base+"/")&&!p.slice(base.length+1).includes("/")&&(op==="!="?v[field]!==value:v[field]===value)).slice(0,max).map(([p])=>snapshot(p))})});
 return {doc:id=>ref(base+"/"+id),where:(...args)=>query(...args)};
}
const db={doc:ref,collection,runTransaction:async cb=>{const pending=[];const result=await cb({get:async r=>{assert.equal(pending.length,0);return snapshot(r.path)},set:(r,v)=>pending.push([r.path,v]),delete:r=>pending.push([r.path,null])});for(const [p,v] of pending){writes.push(p);if(v===null)rows.delete(p);else rows.set(p,v)}return result}};
const users=["a","b","c","owncopy"];
const premium={source:"billing",environment:"production",store:"ttc-beta",plan:"lifetime",paidThroughMs:null,revoked:false};
for(const uid of users){rows.set("approvedUsers/"+uid,{enabled:true});rows.set("subscriptionEntitlements/"+uid,premium)}
const save=(uid,id,b)=>rows.set("users/"+uid+"/books/"+id,b);
const readAccess=async uid=>{reads.push("subscriptionEntitlements/"+uid);return resolveSubscriptionAccess(rows.get("subscriptionEntitlements/"+uid))};
const auth={getUser:async uid=>({uid,email:uid+"@example.test",emailVerified:true,tokensValidAfterTime:"2024-01-01T00:00:00Z"})};
const fail=(code,text)=>{throw Object.assign(Error(text),{code})};
const lookup=service({db,auth,readAccess,fail});
const token=uid=>({uid,token:{email_verified:true,email:uid+"@example.test",auth_time:1800000000}});
const run=(uid,id,data)=>lookup({auth:token(uid),data:data||{bookId:id}});
(async()=>{
 save("a","a1",original);save("a","a2",original);save("b","b1",{...original,notes:"private",cover:"private cover"});save("c","c1",original);
 await indexSavedBook(db,"a","a1");await indexSavedBook(db,"a","a2");await indexSavedBook(db,"b","b1");await indexSavedBook(db,"c","c1");
 // All three are automatically co-members of the same edition group. No
 // pairwise links or unrelated private fields enter the index.
 const group=keys(a)[1];assert(group);const bucket=[...rows].filter(([p])=>p.startsWith("ttcMatchBucketsV1/"+group+"/members/"));
 assert.equal(bucket.length,4);assert.deepEqual(new Set(bucket.map(([,v])=>v.uid)),new Set(["a","b","c"]));assert(!JSON.stringify(bucket).includes("private"));
 const before=writes.length;await indexSavedBook(db,"a","a1");assert.equal(writes.length,before);
 const event=matchingEvent(()=>db);
 await event({params:{uid:"a",bookId:"a1"},data:{before:{data:()=>original},after:{data:()=>({...original,notes:"changed"})}}});
 assert.equal(writes.length,before);
 rows.set("ttcCatalogEditionsV1/"+original.isbn,{status:"verified",record:original,titleKey:"example book"});
 for(const [uid,id] of [["a","a1"],["b","b1"],["c","c1"]]){
  const r=await run(uid,id);assert.equal(r.otherScore,100);assert.equal(r.catalogScore,100);
  assert.deepEqual(Object.keys(r).sort(),["catalogScore","checkedAtMs","eligible","otherScore","ownSignature"].sort());
  assert(!JSON.stringify(r).includes("private cover"));assert(!Object.hasOwn(r,"owner"));
 }
 await assert.rejects(run("a","a1",{bookId:"a1",uid:"b"}),{code:"invalid-argument"});
 rows.set("approvedUsers/b",{enabled:false});rows.set("approvedUsers/c",{enabled:false});
 reads.length=0;
 assert.equal((await run("a","a1")).otherScore,0,"exclude own duplicates and suspended other accounts");
 for(const uid of ["b","c"]){assert.equal(reads.filter(p=>p==="approvedUsers/"+uid).length,1,"one authorization read per owner");assert(!reads.some(p=>p.startsWith("users/"+uid+"/books/")),"no suspended book reads");assert(!reads.includes("subscriptionEntitlements/"+uid),"no entitlement read for suspended owner")}
 rows.set("approvedUsers/b",{enabled:true,deleting:true});reads.length=0;
 assert.equal((await run("a","a1")).otherScore,0,"deletion-pending owner cannot disclose a match");assert(!reads.some(p=>p.startsWith("users/b/books/")));
 await assert.rejects(run("b","b1"),{code:"permission-denied"});
 const sandbox={...premium,store:"app-store",environment:"sandbox"};
 rows.set("approvedUsers/b",{enabled:true});rows.set("subscriptionEntitlements/b",sandbox);
 reads.length=0;assert.equal((await run("a","a1")).otherScore,0,"sandbox grant cannot disclose live match");
 assert.equal(reads.filter(p=>p==="subscriptionEntitlements/b").length,1);assert(!reads.some(p=>p.startsWith("users/b/books/")));
 await assert.rejects(run("b","b1"),{code:"permission-denied"});
 rows.set("subscriptionEntitlements/b",premium);
 // A delayed delete/index event reads the current state, not the event's stale version.
 rows.set("approvedUsers/b",{enabled:true});save("b","b1",{...original,format:"Paperback"});await indexSavedBook(db,"b","b1");
 assert.equal((await run("a","a1")).otherScore,75);
 rows.delete("users/b/books/b1");await indexSavedBook(db,"b","b1");
 assert.equal((await run("a","a1")).otherScore,0);
 await assert.rejects(run("c","c1"),{code:"permission-denied"});
 const limitKey="ttcMatchLookupLimitsV1/"+require("node:crypto").createHash("sha256").update("a").digest("hex");
 const today=new Date().toISOString().slice(0,10);rows.set(limitKey,{uid:"a",day:today,count:79});
 assert.equal((await run("a","missing")).eligible,false);assert.equal(rows.get(limitKey).count,80);
 reads.length=0;await assert.rejects(run("a","a1"),{code:"resource-exhausted"});assert(!reads.includes("users/a/books/a1"),"exhausted lookup must not fetch the book");
 console.log("PASS conservative transitive exact-edition groups, no personal data/duplicate owners, metadata-only index updates, catalog comparison, lower scores, revoked/deleted candidates, caller-owned lookup");
})().catch(e=>{console.error(e);process.exitCode=1});
