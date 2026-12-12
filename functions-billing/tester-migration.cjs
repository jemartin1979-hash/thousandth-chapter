'use strict';
// Operator-only preflight. No client route and no writes. Verification must
// be repeated in the same transaction as each authorized grant.
const { OWNER_UID, OWNERS_EMAIL } = require('../functions-push/beta-owner');
const { testerCheck } = require('./tester.cjs');
const { resolveSubscriptionAccess } = require('../functions/subscription-access');

function betaCheck(db, user, scope) {
  const {uid}=user;
  const email=user.email?.trim().toLowerCase();
  if(!uid || uid.includes('/') || !email || email.includes('/') || user.disabled || !user.emailVerified)
    throw Error('Invalid verified beta account');
  if (!['with-books','all-selected'].includes(scope)) throw Error('Select the intended beta scope');
  const owner=uid===OWNER_UID;
  if(owner && !OWNERS_EMAIL(email)) throw Error('Owner identity mismatch');
  const checkRoster=owner?null:testerCheck(db,user);
  return async tx=>{
    const approval=(await tx.get(db.doc('approvedUsers/'+uid))).data();
    if(approval?.enabled!==true || (approval.email && approval.email.trim().toLowerCase()!==email))
      throw Error('Account approval changed');
    if(checkRoster) await checkRoster(tx);
    if(scope==='with-books' && (await tx.get(db.collection('users/'+uid+'/books').select().limit(1))).empty)
      throw Error('Existing cloud library required');
    const grant=await tx.get(db.doc('subscriptionEntitlements/'+uid));
    if(grant.exists) throw Error('Existing subscription must be reviewed separately');
    // A revoked beta grant is retained in the purchase ledger. Never reissue
    // one while filling missing records or replace a previous store purchase.
    if(!(await tx.get(db.collection('billingPurchases').where('uid','==',uid).select().limit(1))).empty)
      throw Error('Previous billing history requires separate review');
  };
}

async function preflight(db, auth, scope){
  if(!['with-books','all-selected'].includes(scope)) throw Error('Select the intended beta scope');
  const approvals=await db.collection('approvedUsers').where('enabled','==',true).select().limit(201).get();
  if(!approvals.size || approvals.size>200) throw Error('Unexpected beta size');
  const selected=[], summary={approved:approvals.size,ready:0,eligible:0,free:0,review:0};
  for(const {id:uid} of approvals.docs){
    const grant=(await db.doc('subscriptionEntitlements/'+uid).get()).data();
    if(resolveSubscriptionAccess(grant).canUseWeb){summary.ready++;continue}
    if(scope==='with-books' && (await db.collection('users/'+uid+'/books').select().limit(1).get()).empty){
      summary.free++;continue;
    }
    const user=await auth.getUser(uid);
    if(user.uid!==uid)throw Error('Wrong tester identity');
    try {
      const check=betaCheck(db,user,scope);
      await db.runTransaction(check,{readOnly:true});
      selected.push(uid);summary.eligible++;
    } catch(e){
      if (e.code || !/^(Invalid verified beta account|Owner identity mismatch|Account approval changed|No matching owner-approved tester record for this UID\.|Existing cloud library required|Existing subscription must be reviewed separately|Previous billing history requires separate review)$/.test(e.message)) throw e;
      summary.review++;
    }
  }
  return {selected,summary};
}
module.exports={betaCheck,preflight};
