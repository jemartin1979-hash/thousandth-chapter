// Use the same emulator and same account IDs through both changes of policy.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const { doc, setDoc, getDocFromServer, updateDoc, getDocsFromServer, collection } = require('firebase/firestore');

const endpoint = process.env.FIRESTORE_EMULATOR_HOST || '';
assert.match(endpoint, /^(127\.0\.0\.1|localhost):\d+$/);
const cohort = Array.from({ length: 6 }, (_, i) => 'rollback-test-' + i);
const legacy = 'firestore.v1.10.1.rules';
const subscription = 'firestore.subscriptions.rules';
const pre108 = 'firestore.pre-108.rules';
const grant = { plan: 'lifetime', store: 'ttc-beta', environment: 'production', source: 'billing', revoked: false, paidThroughMs: null };
const privateDoc = (db, uid, id = 'original') => doc(db, 'users', uid, 'books', id);
const settings = (db, uid) => doc(db, 'users', uid, 'preferences', 'profile');
const user = (env, uid) => env.authenticatedContext(uid, { email_verified: true, email: uid + '@example.test' }).firestore();

async function rehearse(file, phase) {
  const env = await initializeTestEnvironment({
    projectId: 'demo-ttc-subscriptions',
    firestore: { host: endpoint.split(':')[0], port: Number(endpoint.split(':')[1]), rules: fs.readFileSync(file, 'utf8') }
  });
  try {
    if (phase === 0) {
      await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore();
        for (const uid of [...cohort, 'rollback-disabled']) {
          await setDoc(doc(db, 'approvedUsers', uid), { enabled: cohort.includes(uid) });
          await setDoc(doc(db, 'subscriptionEntitlements', uid), grant);
          await setDoc(settings(db, uid), { theme: 'lavender', revision: 0 });
          await setDoc(privateDoc(db, uid), { title: uid, journal: [1, 2], revision: 0 });
        }
      });
    }
    for (const [index, uid] of cohort.entries()) {
      const db = user(env, uid);
      const book = privateDoc(db, uid);
      assert.deepEqual((await getDocFromServer(book)).data(), { title: uid, journal: [1, 2], revision: phase });
      assert.deepEqual((await getDocFromServer(settings(db, uid))).data(), { theme: 'lavender', revision: phase });
      assert.equal((await getDocFromServer(doc(db, 'approvedUsers', uid))).data().enabled, true);
      assert.equal((await getDocsFromServer(collection(db, 'users', uid, 'books'))).size, phase + 1);
      for (let i = 0; i < phase; i++) {
        assert.deepEqual((await getDocFromServer(privateDoc(db, uid, 'added-' + i))).data(), { owner: uid, added: i });
      }
      await updateDoc(book, { revision: phase + 1 });
      await updateDoc(settings(db, uid), { revision: phase + 1 });
      await setDoc(privateDoc(db, uid, 'added-' + phase), { owner: uid, added: phase });
      assert.equal((await getDocFromServer(book)).data().revision, phase + 1);
      const other = privateDoc(db, cohort[(index + 1) % cohort.length]);
      await assertFails(getDocFromServer(other));
      await assertFails(updateDoc(other, { revision: -1 }));
      await assertFails(updateDoc(doc(db, 'subscriptionEntitlements', uid), { revoked: true }));
    }
    await assertFails(getDocFromServer(privateDoc(user(env, 'rollback-disabled'), 'rollback-disabled')));
    await assertFails(getDocFromServer(privateDoc(env.unauthenticatedContext().firestore(), cohort[0])));
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      for (const uid of cohort) {
        assert.deepEqual((await getDocFromServer(doc(db, 'subscriptionEntitlements', uid))).data(), grant);
        assert.equal((await getDocFromServer(settings(db, uid))).data().revision, phase + 1);
        assert.equal((await getDocsFromServer(collection(db, 'users', uid, 'books'))).size, phase + 2);
      }
    });
    console.log('Verified all six libraries in phase', phase, 'under', file);
  } finally {
    await env.cleanup();
  }
}

(async () => {
  await rehearse(legacy, 0);
  await rehearse(subscription, 1);
  await rehearse(legacy, 2);
  console.log('PASS: returning to the original rules preserved private books, later changes, settings and Lifetime grants');
  await rehearse(pre108, 3);
  await rehearse(subscription, 4);
  await rehearse(pre108, 5);
  console.log('PASS: exact pre-108 rules -> candidate -> exact pre-108 rollback preserved existing accounts, books and settings');
})().catch(error => { console.error(error); process.exitCode = 1; });
