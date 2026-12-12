'use strict';
// Operator-only utility. No callable or client can self-enroll in Lifetime.
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { ledger } = require('./ledger');
const { OWNER_UID } = require('../functions-push/beta-owner');

function selectedTester(uid, email, roster, invitation) {
  // A withdrawn or already claimed roster entry takes precedence over a
  // stale invitation. Approval to sign in is never sufficient by itself.
  if (roster) return roster.status === 'claimed' && roster.approvedBy === OWNER_UID &&
    roster.email === email && roster.claimedUid === uid;
  return invitation?.status === 'accepted' && invitation.createdBy === OWNER_UID &&
    invitation.email === email && invitation.acceptedUid === uid;
}

function testerCheck(db, user) {
  const email = user.email?.trim().toLowerCase();
  if (!email || email.includes('/') || !user.emailVerified || user.disabled)
    throw Error('Requires a verified tester account.');
  return async tx => {
    const [roster, invitation] = await Promise.all([
      tx.get(db.doc('betaTesterRoster/'+email)), tx.get(db.doc('invitations/'+email)),
    ]);
    if (!selectedTester(user.uid,email,roster.data(),invitation.data()))
      throw Error('No matching owner-approved tester record for this UID.');
  };
}

async function main() {
  const [projectId, uid, action, flag, ...extra] = process.argv.slice(2);
  if (!projectId || !uid || uid.includes('/') || !['grant','revoke'].includes(action) ||
      (flag && flag !== '--apply') || extra.length) throw Error('Expected PROJECT_ID UID grant|revoke [--apply]');
  initializeApp({ projectId });
  const db = getFirestore(), enable = action === 'grant';
  const check = enable ? testerCheck(db, await getAuth().getUser(uid)) : null;
  if (!flag) {
    if (enable) await db.runTransaction(async tx => {
      if ((await tx.get(db.doc('approvedUsers/'+uid))).data()?.enabled !== true)
        throw Error('Tester access is suspended or missing.');
      await check(tx);
    });
    return console.log('Dry run',projectId,uid,action,'beta Lifetime');
  }
  const grant = await ledger(db).setTester(uid,enable,check);
  console.log('Updated beta Lifetime',projectId,uid,grant?.plan || 'free');
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode=1; });
module.exports = { selectedTester, testerCheck };
