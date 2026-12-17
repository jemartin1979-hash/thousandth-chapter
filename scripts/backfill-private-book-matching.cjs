"use strict";
// Review-only migration fixture. Never runs against a live Firebase project.
// Dry-run counts eligible books without modifying them; --apply is supported
// only in an explicitly configured local Firestore emulator.
const {indexSavedBook}=require("../functions-push/private-book-matching");
const {resolveSubscriptionAccess}=require("../functions-push/subscription-access");
async function backfill(db,documentId,{apply=false}={}){
 let users=0,books=0,after;
 do{
  let query=db.collection("approvedUsers").where("enabled","==",true).orderBy(documentId).limit(100);
  if(after)query=query.startAfter(after);
  const page=await query.get();if(!page.size)break;
  for(const user of page.docs){
   if(user.data().deleting)continue;
   const grant=await db.doc("subscriptionEntitlements/"+user.id).get();
   if(resolveSubscriptionAccess(grant.data()).mobileLibrary!=="premium")continue;
   users++;let cursor;
   do{
    let query=db.collection("users/"+user.id+"/books").orderBy(documentId).limit(100);
    if(cursor)query=query.startAfter(cursor);
    const batch=await query.get();if(!batch.size)break;
    for(const book of batch.docs){books++;if(apply)await indexSavedBook(db,user.id,book.id)}
    cursor=batch.size===100?batch.docs.at(-1).id:null;
   }while(cursor);
  }
  after=page.size===100?page.docs.at(-1).id:null;
 }while(after);
 return {users,books,applied:apply};
}
if(require.main===module){
 if(!process.env.FIRESTORE_EMULATOR_HOST||!(/^demo-ttc(?:-|$)/.test(process.env.GCLOUD_PROJECT||""))||process.argv.slice(2).some(arg=>arg!=="--apply")){
  console.error("Use a local Firestore emulator and demo-ttc-* project only.");process.exitCode=1;
 }else{
  const {initializeApp}=require("firebase-admin/app"),{getFirestore,FieldPath}=require("firebase-admin/firestore");
  initializeApp({projectId:process.env.GCLOUD_PROJECT});
  backfill(getFirestore(),FieldPath.documentId(),{apply:process.argv.includes("--apply")}).then(console.log).catch(e=>{console.error(e);process.exitCode=1});
 }
}
module.exports={backfill};
