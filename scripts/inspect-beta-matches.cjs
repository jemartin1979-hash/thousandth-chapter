'use strict';
// Read-only, pinned to the original six approvals. Report aggregate counts
// and one digest of the entire cohort so an operator can detect replacements.
const {createHash}=require('node:crypto');
const {OWNER_UID,OWNERS_EMAIL}=require('../functions-push/beta-owner');

function fingerprint(docs){
  if (docs.length!==6 || docs.some(s=>s.createTime.toMillis()>Date.parse('2026-12-12T18:43:08Z')))
    throw Error('The approved cohort has changed');
  return createHash('sha256').update(JSON.stringify(docs.map(s=>[s.id,s.createTime.toMillis()]).sort())).digest('hex');
}
async function inspect(db,auth,{checkHistory=true}={}){
  const approvals=await db.collection('approvedUsers').where('enabled','==',true).select('email').limit(7).get();
  const stats={cohort:fingerprint(approvals.docs),approved:6,owner:0,claimed:0,accepted:0,review:0,existing:0,verified:0,authChecked:!!auth};
  for (const doc of approvals.docs) {
    const uid=doc.id, user=auth ? await auth.getUser(uid).catch(e=>{if(e.code!=='auth/user-not-found')throw e;return null}) : null;
    const listed=doc.data().email?.trim().toLowerCase();
    const email=auth?user?.email?.trim().toLowerCase():listed;
    if (checkHistory && ((await db.doc('subscriptionEntitlements/'+uid).get()).exists ||
        !(await db.collection('billingPurchases').where('uid','==',uid).select().limit(1).get()).empty)) {stats.existing++;continue}
    if(!email || email.includes('/') || (auth && (user?.uid!==uid || user.disabled || !user.emailVerified || (listed && email!==listed)))) {stats.review++;continue}
    if(uid===OWNER_UID){
      if(!OWNERS_EMAIL(email)){stats.review++;continue}
      stats.owner++;
    }else{
      const roster=(await db.doc('betaTesterRoster/'+email).get()).data();
      const legacy=roster?null:(await db.doc('invitations/'+email).get()).data();
      if(roster?.email===email && roster.approvedBy===OWNER_UID && roster.claimedUid===uid && roster.status==='claimed')stats.claimed++;
      else if(legacy?.email===email && legacy.createdBy===OWNER_UID && legacy.acceptedUid===uid && legacy.status==='accepted')stats.accepted++;
      else {stats.review++;continue}
    }
    if(auth)stats.verified++;
  }
  return stats;
}
async function main(){
  const {initializeApp,deleteApp}=require('firebase-admin/app');
  const {getFirestore}=require('firebase-admin/firestore');
  const {getAuth}=require('firebase-admin/auth');
  const app=initializeApp({projectId:'thousandth-chapter-dev'});
  try{
    const db=getFirestore(app);
    console.log('Beta roster matches',JSON.stringify(await inspect(db,null)));
    if(process.env.CHECK_AUTH==='yes')console.log('Verified beta matches',JSON.stringify(await inspect(db,getAuth(app))));
  }finally{await deleteApp(app)}
}
if(require.main===module)main().catch(e=>{
  console.error('Beta roster verification incomplete',/^(?:[0-9]{1,3}|auth\/[a-z-]+)$/.test(e.code)?e.code:'unconfirmed');
  process.exitCode=1;
});
module.exports={inspect,fingerprint};
