'use strict';
const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const {fingerprint,inspect} = require('./inspect-beta-matches.cjs');

async function verify(db,auth,resolveSubscriptionAccess,expected){
  const approvals=await db.collection('approvedUsers').where('enabled','==',true).select('email').limit(7).get();
  if(fingerprint(approvals.docs)!==expected)throw Error('Approval list changed');
  const matches=await inspect(db,auth,{checkHistory:false});
  if(matches.cohort!==expected || matches.verified!==6 || matches.owner!==1 || matches.review!==0)
    throw Error('Verified roster changed');
  const grants=await db.collection('subscriptionEntitlements').select().limit(7).get();
  const receipts=await db.collection('billingPurchases').where('store','==','ttc-beta').select().limit(7).get();
  if(grants.size!==6 || receipts.size!==6) throw Error('Unexpected grant count');
  const counts={verified:matches.verified,lifetime:0,web:0,mobile:0,edit:0,libraries:0,matchedReceipts:0};
  for(const {id:uid} of approvals.docs){
    const key=createHash('sha256').update('production:ttc-beta:'+uid).digest('hex');
    const [entitlement,purchase,books]=await Promise.all([
      db.doc('subscriptionEntitlements/'+uid).get(),db.doc('billingPurchases/'+key).get(),
      db.collection('users/'+uid+'/books').select().limit(1).get()
    ]);
    const grant=entitlement.data(), entry=purchase.data();
    const shared={environment:'production',store:'ttc-beta',plan:'lifetime',paidThroughMs:null,revoked:false};
    if(!isDeepStrictEqual(grant,{...shared,source:'billing',recurringStore:null}) ||
       !Number.isSafeInteger(entry?.checkedAt) || entry.checkedAt<=0 ||
       !isDeepStrictEqual(entry,{...shared,uid,checkedAt:entry.checkedAt,input:null,nextCheckMs:null}))
       throw Error('Unexpected record');
    const access=resolveSubscriptionAccess(grant);
    if(!access.betaTester||!access.canUseWeb||!access.canChangeBooks||access.mobileLibrary!=='premium'||
       access.limits!==null||access.paidThroughMs!==null||!access.premiumFeatures.includes('cloudBackupAndSync'))
      throw Error('Incomplete access');
    counts.matchedReceipts++;counts.lifetime++;counts.web++;counts.mobile++;counts.edit++;
    if(!books.empty)counts.libraries++;
  }
  return counts;
}

async function main(){
  const {initializeApp,deleteApp}=require('firebase-admin/app');
  const {getFirestore}=require('firebase-admin/firestore');
  const {getAuth}=require('firebase-admin/auth');
  const {resolveSubscriptionAccess}=require('../verified-policy/functions/subscription-access');
  const app=initializeApp({projectId:'thousandth-chapter-dev'});
  try{
    const totals=await verify(getFirestore(app),getAuth(app),resolveSubscriptionAccess,process.env.EXPECTED_COHORT);
    console.log('Confirmed beta Lifetime',JSON.stringify(totals));
  }finally{await deleteApp(app)}
}
if(require.main===module)main().catch(e=>{
  const reason=['Approval list changed','Verified roster changed','Unexpected grant count','Unexpected record','Incomplete access'].includes(e.message)?e.message:e.name;
  console.error('Access audit incomplete',reason,/^(?:[0-9]{1,3}|auth\/[a-z-]+)$/.test(e.code)?e.code:'review required');
  process.exitCode=1;
});
module.exports={verify};
