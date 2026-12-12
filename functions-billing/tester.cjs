'use strict';
// Operator-only utility. No callable or client can self-enroll in Lifetime.
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { ledger } = require('./ledger');
async function main() {
  const [projectId, uid, action, flag] = process.argv.slice(2);
  if (!projectId || !uid || uid.includes('/') || !['grant','revoke'].includes(action) ||
      (flag && flag !== '--apply')) throw Error('Expected PROJECT_ID UID grant|revoke [--apply]');
  initializeApp({ projectId });
  const db = getFirestore(), user = await getAuth().getUser(uid);
  if (!user.emailVerified || user.disabled || (await db.doc('approvedUsers/'+uid).get()).data()?.enabled !== true)
    throw Error('Requires an approved, verified tester.');
  if (!flag) return console.log('Dry run',projectId,uid,action,'beta Lifetime');
  const grant = await ledger(db).setTester(uid,action === 'grant');
  console.log('Updated beta Lifetime',projectId,uid,grant?.plan || 'free');
}
main().catch(e => { console.error(e.message); process.exitCode=1; });
