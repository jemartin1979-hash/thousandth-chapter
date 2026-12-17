'use strict';
// Maintenance is an upgrade to an already entitlement-gated database,
// not the original six-account Lifetime migration. Read and verify the
// current approved cohort, without writing memberships or reading books.
const {resolveSubscriptionAccess}=require('../functions/subscription-access');
const {OWNER_UID,OWNERS_EMAIL}=require('../functions-push/beta-owner');
const plans=['monthly','annual','lifetime'];
const emailKey=v=>typeof v==='string'?v.trim().toLowerCase():'';
const knownStore=g=>['app-store','google-play'].includes(g?.store)||(g?.store==='ttc-beta'&&g.source==='billing'&&(g.plan==='lifetime'||g.ownerAssigned===true));
const cutoff=r=>r.graceUntilMs??r.paidThroughMs;
function ruleAllows(g,now){
 return !!g&&knownStore(g)&&g.environment==='production'&&g.revoked===false&&
  (g.plan==='lifetime'||(['monthly','annual'].includes(g.plan)&&Number.isSafeInteger(g.paidThroughMs)&&g.paidThroughMs>now));
}
function validReceipt(r,uid){
 return r.uid===uid&&r.environment==='production'&&!r.superseded&&typeof r.revoked==='boolean'&&
  Number.isSafeInteger(r.checkedAt)&&r.checkedAt>0&&plans.includes(r.plan)&&
  ['ttc-beta','app-store','google-play'].includes(r.store)&&
  (r.plan==='lifetime'||Number.isSafeInteger(cutoff(r))&&cutoff(r)>0);
}
function receiptMatches(g,r,uid){
 return validReceipt(r,uid)&&r.store===g.store&&r.plan===g.plan&&r.revoked===g.revoked&&
  (g.plan==='lifetime'?r.paidThroughMs===null:cutoff(r)===g.paidThroughMs)&&
  (g.store!=='ttc-beta'||(g.ownerAssigned===true)===(r.ownerAssigned===true))&&
  (!g.revoked||g.freeSinceMs===undefined||g.freeSinceMs===r.freeSinceMs);
}
async function audit(db,auth,{ownerUid=OWNER_UID,ownerEmail=OWNERS_EMAIL,now=Date.now(),requireOff=true}={}){
 const result=await db.runTransaction(async tx=>{
  const [approvals,policy]=await Promise.all([
   tx.get(db.collection('approvedUsers').where('enabled','==',true).select('email','enabled').limit(201)),
   tx.get(db.doc('appConfig/maintenance'))
  ]);
  if(!approvals.size||approvals.size>200)throw Error('Unexpected approved cohort size');
  const state=policy.data();
  if((state&&typeof state.enabled!=='boolean')||(requireOff&&state?.enabled===true))throw Error('Maintenance must remain off for the first rollout');
  // A deleted Auth account may leave an enabled approval record. Preserve it
  // and still verify any grants/receipts; count only existing identities as testers.
  const counts={approved:approvals.size,orphanedApprovals:0,orphanedCloudGrants:0,owner:0,free:0,monthly:0,annual:0,lifetime:0,cloud:0,verifiedReceipts:0};
  for(const account of approvals.docs){
   const uid=account.id,listed=emailKey(account.data().email);
   let absent=false;
   const [user,entitlement,purchases]=await Promise.all([
    auth.getUser(uid).catch(e=>{
     // Only an explicit Firebase user-not-found for a non-owner is an orphan.
     // Every other auth error, including permission failures, blocks the rollout.
     if(e?.code!=='auth/user-not-found'||uid===ownerUid)throw e;
     absent=true;return null;
    }),
    tx.get(db.doc('subscriptionEntitlements/'+uid)),
    tx.get(db.collection('billingPurchases').where('uid','==',uid)
      .select('uid','store','environment','plan','paidThroughMs','graceUntilMs','revoked','superseded','checkedAt','ownerAssigned','freeSinceMs').limit(101))
   ]);
   if(!absent&&(!user||user.uid!==uid||user.disabled||user.emailVerified!==true||!emailKey(user.email)||(listed&&listed!==emailKey(user.email))))throw Error('Approved account identity requires review');
   if(purchases.size>100)throw Error('Purchase coverage requires review');
   const rows=purchases.docs.map(s=>s.data()),g=entitlement.data(),access=resolveSubscriptionAccess(g,now),cloud=ruleAllows(g,now);
   if(access.canUseWeb!==cloud||(cloud&&(!access.canChangeBooks||access.mobileLibrary!=='premium'||g.source!=='billing')))throw Error('Cloud access does not match existing rules');
   if(g&&(g.store==='ttc-beta'||cloud)){
    if(g.source!=='billing'||!rows.some(r=>receiptMatches(g,r,uid)))throw Error('Server grant and receipt do not match');
    counts.verifiedReceipts++;
   }
   if(!g&&rows.some(r=>validReceipt(r,uid)&&r.revoked===false&&(r.plan==='lifetime'||cutoff(r)>now)))throw Error('Active receipt lacks access record');
   if(absent){
    // Never revoke an approval, grant or receipt on a read-only release audit.
    // Orphaned records are reported, not treated as existing signed-in users.
    counts.orphanedApprovals++;
    if(cloud)counts.orphanedCloudGrants++;
    continue;
   }
   if(uid===ownerUid){
    if(!ownerEmail(emailKey(user.email))||!cloud)throw Error('Owner cloud access is not confirmed');
    counts.owner++;
   }
   if(!Object.hasOwn(counts,access.plan))throw Error('Unknown subscription plan');
   counts[access.plan]++;
   if(cloud)counts.cloud++;
  }
  if(counts.owner!==1)throw Error('Owner account is not approved');
  return counts;
 },{readOnly:true});
 return result;
}
async function main(){
 const {initializeApp,deleteApp}=require('firebase-admin/app');
 const {getFirestore}=require('firebase-admin/firestore');
 const {getAuth}=require('firebase-admin/auth');
 const app=initializeApp({projectId:'thousandth-chapter-dev'});
 try{console.log('Verified current approved account access',JSON.stringify(await audit(getFirestore(app),getAuth(app),{requireOff:!process.argv.includes('--allow-enabled')})));}
 finally{await deleteApp(app)}
}
if(require.main===module)main().catch(e=>{
 const known=['Unexpected approved cohort size','Maintenance must remain off for the first rollout','Approved account identity requires review','Purchase coverage requires review','Cloud access does not match existing rules','Server grant and receipt do not match','Active receipt lacks access record','Owner cloud access is not confirmed','Unknown subscription plan','Owner account is not approved'];
 const category=typeof e.code==='number'?e.code:typeof e.code==='string'&&/^[a-zA-Z0-9_/-]{1,96}$/.test(e.code)?e.code:'unclassified';
 const detail=/requires an index|missing index/i.test(e.message||'')?'index required':/credentials|credential|external account/i.test(e.message||'')?'credential check failed':'review required';
 console.error('Current account audit incomplete:',known.includes(e.message)?e.message:category+' ('+detail+')');process.exitCode=1;
});
module.exports={audit,ruleAllows,receiptMatches};
