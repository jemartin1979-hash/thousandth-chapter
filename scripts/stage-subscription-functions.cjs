'use strict';
// Prepare only the seven non-mail endpoints. The complete default codebase also
// registers email secrets that this package neither needs nor has access to.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const names = ['getSubscriptionAccess', 'claimFreeIsbnScan', 'getExpiredLibraryPage',
  'ttcCatalogLookup', 'ttcCatalogPropose', 'ttcCatalogReview', 'reportBetaAppActivity'];

function stage(root) {
  const config = JSON.parse(fs.readFileSync('firebase.json','utf8')).functions;
  assert.deepEqual(config, { source:'functions', runtime:'nodejs22' });
  const source = fs.readFileSync('functions/index.js','utf8');
  const marker = "const { subscriptionAccessReader } = require('./subscription-access');";
  const parts = source.split(marker);
  assert.equal(parts.length, 2);
  const lines = parts[0].split('\n');
  const header = ['const { onCall, HttpsError } =', 'const { initializeApp } =',
    'const { getAuth } =', 'const { getFirestore, FieldValue, FieldPath } =',
    'initializeApp();', 'const {requireOwner,testerByEmail} =', 'const db = getFirestore();',
    'const {guardMaintenance,guarded:wrapMaintenance}=', 'const guarded=handler=>',
    'const {adminGateway}=', 'const privateAdmin=', 'const reject ='].map(start => {
      const hits = lines.filter(line => line.startsWith(start));
      assert.equal(hits.length, 1, 'Check callable dependency '+start);
      return hits[0];
    });
  // Explicitly exclude the one newly added secret-bearing member email endpoint.
  const mailStart = "const {memberEmail}=require('./admin-member-email');";
  const activityStart = "exports.reportBetaAppActivity=onCall(";
  const start = parts[1].indexOf(mailStart), stop = parts[1].indexOf(activityStart);
  assert.ok(start >= 0 && stop > start, 'Expected exact Phase 2 mail boundary');
  assert.equal(parts[1].split(mailStart).length, 2);
  assert.equal(parts[1].split(activityStart).length, 2);
  const mail = parts[1].slice(start, stop);
  assert.deepEqual(Array.from(mail.matchAll(/^exports\.(\w+)\s*=/gm), m => m[1]), ['adminTesterEmail']);
  const content = header.join('\n')+'\n'+marker+parts[1].slice(0,start)+parts[1].slice(stop);
  assert.doesNotMatch(content,/defineSecret|RESEND_API_KEY|\bsecrets\s*:/);
  assert.deepEqual(Array.from(content.matchAll(/^exports\.(\w+)\s*=/gm), m => m[1]).sort(), [...names].sort());
  const out = path.join(root, 'functions');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(root,'firebase.json'),JSON.stringify({functions:config}));
  fs.writeFileSync(path.join(out,'index.js'),content);
  for (const file of ['package.json','package-lock.json','beta-owner.js','subscription-access.js',
    'community-catalog.js','admin-gateway.js','provider-policy.js','community-cover-submissions.js','open-editions.js','provider-routing.js','free-scan-usage.js','expired-library.js','maintenance.js','live-session.js','member-activity.js']) {
    fs.copyFileSync(path.join('functions', file), path.join(out, file));
  }
}

async function verify(root) {
  const entries = require(path.join(root, 'functions', 'index.js'));
  assert.deepEqual(Object.keys(entries).sort(),[...names].sort());
  for (const name of names) {
    const endpoint = entries[name].__endpoint;
    assert.ok(endpoint && endpoint.callableTrigger, 'Expected callable '+name);
    assert.ok(!endpoint.secretEnvironmentVariables?.length);
    assert.deepEqual(endpoint.region,['us-central1']);
  }
  for (const [name, code] of [['getSubscriptionAccess','permission-denied'],
      ['claimFreeIsbnScan','permission-denied'],['getExpiredLibraryPage','permission-denied']]) {
    await assert.rejects(async () => entries[name].run({data:{}}), err => err.code === code);
  }
  await assert.rejects(async()=>entries.ttcCatalogReview.run({data:{action:'list'}}),e=>e.code==='permission-denied'&&e.message==='Private administration console required.');
  console.log('PASS: isolated seven US-central callables, no mail bindings, three signed-out access checks');
}

const [op, root] = process.argv.slice(2);
assert.ok(path.isAbsolute(root));
if(op === 'stage') stage(root);
else if(op === 'verify') verify(root).catch(e => { console.error(e); process.exitCode=1; });
else throw new Error('Expected stage or verify');
