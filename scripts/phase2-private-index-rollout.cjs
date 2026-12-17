'use strict';
// Review-only rollout tool. No deployment and no application book mutation.
// Use --plan first; --apply is explicitly bounded to the approved plan.
const {execFileSync}=require('node:child_process');
const {indexSavedBook,keys}=require('../functions-push/private-book-matching');
const {identity}=require('../functions-push/match-confidence');
const {resolveSubscriptionAccess}=require('../functions-push/subscription-access');
const PROJECT='thousandth-chapter-dev', NUMBER='409262482559';
const MAX_USERS=100, MAX_BOOKS=20000;
function check(ok,message){if(!ok)throw Error(message)}
async function plan(db,auth,documentId){
 const entries=[];let users=0,examined=0,after;
 do{
  let q=db.collection('approvedUsers').where('enabled','==',true).orderBy(documentId).limit(100);
  if(after)q=q.startAfter(after);
  const page=await q.get();if(!page.size)break;
  for(const doc of page.docs){
   if(doc.data().deleting)continue;
   const grant=await db.doc('subscriptionEntitlements/'+doc.id).get();
   if(resolveSubscriptionAccess(grant.data()).mobileLibrary!=='premium')continue;
   let account;try{account=await auth.getUser(doc.id)}catch(e){if(e?.code==='auth/user-not-found')continue;throw e}
   if(account.disabled||!account.emailVerified)continue;
   check(++users<=MAX_USERS,'Eligible user limit exceeded; review migration scope');
   let cursor;
   do{
    let books=db.collection('users/'+doc.id+'/books').orderBy(documentId).limit(100);
    if(cursor)books=books.startAfter(cursor);
    const batch=await books.get();if(!batch.size)break;
    for(const b of batch.docs){
     check(++examined<=MAX_BOOKS,'Book scan limit exceeded; review migration scope');
     if(keys(identity(b.data())).length)entries.push({uid:doc.id,bookId:b.id});
    }
    cursor=batch.size===100?batch.docs.at(-1).id:null;
   }while(cursor);
  }
  after=page.size===100?page.docs.at(-1).id:null;
 }while(after);
 return {users,examined,entries};
}
async function main(){
 const args=process.argv.slice(2);
 const apply=args[0]==='--apply';
 check((!apply&&args.length===1&&args[0]==='--plan')||(apply&&args.length===3&&/^--users=\d+$/.test(args[1])&&/^--books=\d+$/.test(args[2])),'Use --plan or --apply --users=N --books=N');
 check(!process.env.FIRESTORE_EMULATOR_HOST&&!process.env.FIREBASE_AUTH_EMULATOR_HOST,'This reviewed migration uses explicit live project only');
 check(process.env.GCLOUD_PROJECT===PROJECT&&process.env.GOOGLE_CLOUD_PROJECT===PROJECT,'Set both explicit live project environment values');
 check(execFileSync('gcloud',['projects','describe',PROJECT,'--format=value(projectNumber)'],{encoding:'utf8'}).trim()===NUMBER,'Unexpected production project number');
 // The production release workflow must set this only after all cloud auth
 // and provider gates are independently verified. A plan never needs it.
 if(apply)check(process.env.TTC_PHASE2_AUTH_GATE_VERIFIED==='099','Full auth gate is not verified; apply forbidden');
 const {initializeApp,applicationDefault}=require('firebase-admin/app');
 const {getFirestore,FieldPath}=require('firebase-admin/firestore');
 const {getAuth}=require('firebase-admin/auth');
 const app=initializeApp({projectId:PROJECT,credential:applicationDefault()});
 const db=getFirestore(app), auth=getAuth(app);
 const planned=await plan(db,auth,FieldPath.documentId());
 console.log(JSON.stringify({mode:apply?'apply-reviewed':'plan-read-only',eligibleUsers:planned.users,examinedBooks:planned.examined,indexEligibleBooks:planned.entries.length}));
 if(!apply)return;
 check(planned.users===Number(args[1].split('=')[1])&&planned.entries.length===Number(args[2].split('=')[1]),'Current cohort/count differs from the approved plan; no writes made');
 let applied=0;
 for(const item of planned.entries){
  // indexSavedBook re-reads the current book and old index in a transaction.
  // The operation is idempotent and never modifies the book itself.
  await indexSavedBook(db,item.uid,item.bookId);applied++;
 }
 console.log(JSON.stringify({processedIndexBooks:applied}));
}
if(require.main===module)main().catch(e=>{console.error('Migration stopped. Review the aggregate plan and cloud operation status.');process.exitCode=1});
module.exports={plan};
