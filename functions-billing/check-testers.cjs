'use strict';
// Read-only beta audit. Counts only. Never return account details or book content.
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { OWNER_UID } = require('../functions-push/beta-owner');
const { selectedTester } = require('./tester.cjs');
const { resolveSubscriptionAccess } = require('../functions/subscription-access');

async function inspect(db, auth) {
  const result = { approved:0, activeCloud:0, eligibleWithoutGrant:0, ownerWithoutGrant:0,
    needsReview:0, inactive:0, librariesWithoutAccess:0, eligibleLibraries:0 };
  // Limit the scope to the existing internal beta. Reject incomplete inventories.
  const approvals = await db.collection('approvedUsers').where('enabled','==',true).select().limit(201).get();
  if (!approvals.size || approvals.size > 200) throw Error('Unexpected beta size');
  for (const account of approvals.docs) {
    result.approved++;
    const uid = account.id;
    const grant = await db.doc('subscriptionEntitlements/'+uid).get();
    const access = resolveSubscriptionAccess(grant.data());
    if (access.canUseWeb && access.mobileLibrary === 'premium') {
      result.activeCloud++;
      continue;
    }
    const books = await db.collection('users/'+uid+'/books').select().limit(1).get();
    if (!books.empty) result.librariesWithoutAccess++;
    let user;
    try { user = await auth.getUser(uid); }
    catch (err) { if (err.code !== 'auth/user-not-found') throw err; }
    const email = user?.email?.trim().toLowerCase();
    if (!email || user.disabled || !user.emailVerified || user.uid !== uid || email.includes('/')) {
      result.inactive++;
      continue;
    }
    if (uid === OWNER_UID) { result.ownerWithoutGrant++; continue; }
    const [roster, invitation] = await Promise.all([
      db.doc('betaTesterRoster/'+email).get(), db.doc('invitations/'+email).get(),
    ]);
    if (!grant.exists && selectedTester(uid,email,roster.data(),invitation.data())) {
      result.eligibleWithoutGrant++;
      if (!books.empty) result.eligibleLibraries++;
    } else result.needsReview++;
  }
  return result;
}

async function main() {
  if (process.argv.length !== 2 || process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)
    throw Error('Expected a read-only dev inventory');
  const app = initializeApp({projectId:'thousandth-chapter-dev'});
  try {
    const counts = await inspect(getFirestore(app), getAuth(app));
    console.log('Beta readiness counts', JSON.stringify(counts));
    if (counts.librariesWithoutAccess || counts.eligibleWithoutGrant || counts.ownerWithoutGrant)
      console.log('Do not enable cloud restrictions until existing access is reconciled.');
  } finally { await deleteApp(app); }
}
if (require.main === module) main().catch(err=>{
  const code=String(err.code||'unknown');
  console.error('Beta audit incomplete',/^(?:[0-9]{1,3}|auth\/[a-z-]+)$/.test(code)?code:'unknown');
  process.exitCode=1;
});
module.exports={inspect};
