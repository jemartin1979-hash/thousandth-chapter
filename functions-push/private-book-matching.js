"use strict";
const {activeApproval}=require('./live-session');
const {createHash}=require("node:crypto");
const {identity,workKey,editionKey,confidence}=require("./match-confidence");
const hash=s=>createHash("sha256").update(s).digest("hex");
const validId=x=>typeof x==="string"&&x.length>0&&x.length<=1500&&!x.includes("/")&&x!=="."&&x!=="..";
const stateId=(uid,id)=>hash(JSON.stringify([uid,id]));
const keys=i=>i?[workKey(i)&&"work-"+hash(workKey(i)),editionKey(i)&&"edition-"+hash(editionKey(i))].filter(Boolean):[];
const bucket=(db,key)=>db.collection("ttcMatchBucketsV1/"+key+"/members");
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// A sandbox purchase can unlock device-only Premium, never production cloud data.
const productionPremium=access=>access?.canUseWeb===true&&access.mobileLibrary==="premium"&&access.premiumFeatures?.includes("cloudBackupAndSync");
// Current authoritative book is re-read in the transaction. A delayed event,
// duplicate event, removal or an edit cannot restore an old index membership.
async function indexSavedBook(db,uid,id){
 if(!validId(uid)||!validId(id))return;
 const member=stateId(uid,id),book=db.doc("users/"+uid+"/books/"+id),pointer=db.doc("ttcMatchBookStateV1/"+member);
 await db.runTransaction(async tx=>{
  const [live,old]=await Promise.all([tx.get(book),tx.get(pointer)]);
  const next=keys(identity(live.data())),previous=old.data()?.keys||[];
  if(same(next,previous))return;
  for(const key of previous)if(typeof key==="string"&&/^(work|edition)-[a-f0-9]{64}$/.test(key)&&!next.includes(key))tx.delete(bucket(db,key).doc(member));
  for(const key of next)if(!previous.includes(key))tx.set(bucket(db,key).doc(member),{uid,bookId:id});
  if(next.length)tx.set(pointer,{uid,bookId:id,keys:next});else if(old.exists)tx.delete(pointer);
 });
}
function matchingEvent(db){
 return async event=>{
  const before=identity(event.data?.before?.data()),after=identity(event.data?.after?.data());
  if(same(before,after))return;
  await indexSavedBook(db(),event.params.uid,event.params.bookId);
 };
}
async function authorized(request,{db,auth,readAccess,fail}){
 const session=request.auth;
 if(!session?.uid||!validId(session.uid)||session.token?.email_verified!==true||typeof session.token.email!=="string")fail("permission-denied","Verified approved account required.");
 const live=await auth.getUser(session.uid).catch(()=>null);
 if(!live||live.disabled||!live.emailVerified||live.email?.toLowerCase()!==session.token.email.toLowerCase()||
    !Number.isSafeInteger(session.token.auth_time)||!(session.token.auth_time*1000>=Date.parse(live.tokensValidAfterTime)))fail("permission-denied","Sign in again.");
 const grant=await db.doc("approvedUsers/"+session.uid).get();
 if(!activeApproval(grant.data()))fail("permission-denied","Premium library required.");
 const access=await readAccess(session.uid);
 if(!productionPremium(access))fail("permission-denied","Premium library required.");
 return session.uid;
}
// Fixed per-account daily budget; the endpoint accepts only the caller's
// actual saved book ID (no arbitrary ISBN query, no owner/list selector).
async function reserve(db,uid,fail,now){
 const day=new Date(now()).toISOString().slice(0,10),ref=db.doc("ttcMatchLookupLimitsV1/"+hash(uid));
 await db.runTransaction(async tx=>{const prior=(await tx.get(ref)).data();const n=prior?.day===day?prior.count||0:0;if(n>=80)fail("resource-exhausted","Matching refresh limit reached.");tx.set(ref,{uid,day,count:n+1})});
}
async function privateScore(db,uid,own,readAccess){
 let best=0;
 // Per invocation only; never retain authorization across calls or users.
 // Avoid both entitlement and book reads for suspended accounts, and repeat
 // approval/entitlement reads when several candidate books share an owner.
 const permissions=new Map();
 const eligible=async otherUid=>{
  if(!permissions.has(otherUid))permissions.set(otherUid,(async()=>{
   const grant=(await db.doc("approvedUsers/"+otherUid).get()).data();
   return activeApproval(grant)&&productionPremium(await readAccess(otherUid));
  })());
  return permissions.get(otherUid);
 };
 // Exact edition bucket first, then bounded same-work suggestions. Do not
 // fetch anyone's whole library. Check current source and access before even
 // returning the anonymous boolean/score. No count, names, IDs or metadata leave.
 for(const key of keys(own).reverse()){
  const page=await bucket(db,key).where("uid","!=",uid).limit(8).get();
  for(const doc of page.docs){
   const other=doc.data();
   if(!validId(other?.uid)||other.uid===uid||!validId(other.bookId))continue;
   if(!await eligible(other.uid))continue;
   const live=await db.doc("users/"+other.uid+"/books/"+other.bookId).get();
   const current=identity(live.data());if(!keys(current).includes(key))continue;
   best=Math.max(best,confidence(own,current));
   if(best===100)return best;
  }
 }
 return best;
}
async function catalogScore(db,own){
 let best=0;
 const consider=row=>{if(row?.status==="verified")best=Math.max(best,confidence(own,identity(row.record)))};
 if(own.isbn)consider((await db.doc("ttcCatalogEditionsV1/"+own.isbn).get()).data());
 // One bounded exact title query only if no exact edition was found.
 if(best<100){const page=await db.collection("ttcCatalogEditionsV1").where("titleKey","==",own.title).limit(8).get();for(const doc of page.docs)consider(doc.data())}
 return best;
}
function service({db,auth,readAccess,fail,now=Date.now}){
 return async request=>{
  const uid=await authorized(request,{db,auth,readAccess,fail});
  const {bookId}=request.data||{};
  if(!validId(bookId)||Object.keys(request.data).length!==1)fail("invalid-argument","Select a saved book.");
  // Invalid or missing saved IDs consume the same bounded lookup budget. A
  // stale/malicious client cannot bypass it by requesting nonexistent books.
  await reserve(db,uid,fail,now);
  const own=identity((await db.doc("users/"+uid+"/books/"+bookId).get()).data());
  if(!own)return {catalogScore:0,otherScore:0,checkedAtMs:now(),eligible:false,ownSignature:null};
  const [catalog,other]=await Promise.all([catalogScore(db,own),privateScore(db,uid,own,readAccess)]);
  return {catalogScore:catalog,otherScore:other,checkedAtMs:now(),eligible:true,ownSignature:JSON.stringify(own)};
 };
}
module.exports={keys,indexSavedBook,matchingEvent,privateScore,catalogScore,service};
