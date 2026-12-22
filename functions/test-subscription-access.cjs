const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { resolveSubscriptionAccess } = require('./subscription-access');

const now = 1800000000000;
const storeRecord = { store: 'app-store', environment: 'production', revoked: false };
const access = (plan, paidThroughMs, fields = {}) =>
  resolveSubscriptionAccess({ ...storeRecord, plan, paidThroughMs, ...fields }, now);

test('Free starts locally with the published limits and no paid features', () => {
  const free = resolveSubscriptionAccess(undefined, now);
  assert.deepEqual(free.limits, {
    books: 25, savedIsbnScans: 10, customCollections: 1, virtualBookshelves: 1,
    activeAnnualGoals: 1, suggestedHealthFixes: 1,
  });
  assert.equal(free.mobileLibrary, 'free');
  assert.equal(free.canChangeBooks, true);
  assert.equal(free.canUseWeb, false);
  assert.deepEqual(free.premiumFeatures, []);
});

test('Paid plans share Premium features and allow web access', () => {
  const monthly = access('monthly', now + 1);
  for (const record of [monthly, access('annual', now + 1), access('lifetime')]) {
    assert.equal(record.tier, 'premium');
    assert.equal(record.limits, null);
    assert.equal(record.canUseWeb, true);
    assert.deepEqual(record.premiumFeatures, monthly.premiumFeatures);
  }
});

test('account badges reflect only the currently authorized plan', () => {
  for (const plan of ['monthly','annual','lifetime']) {
    assert.equal(access(plan,now+1).plan,plan);
    assert.equal(access(plan,now+1,{revoked:true}).plan,'free');
  }
  assert.equal(resolveSubscriptionAccess(null,now).plan,'free');
  assert.equal(access('monthly',now).plan,'free');
  assert.equal(access('annual',now).plan,'free');
  assert.equal(access('lifetime',null,{store:'ttc-beta',source:'billing'}).plan,'lifetime');
  assert.equal(access('annual',now+1,{source:'billing',inGracePeriod:true}).plan,'annual');
});

test('Sandbox access can exercise Premium on mobile and has no paid web access', () => {
  const sandbox = access('monthly', now + 1, { store: 'google-play', environment: 'sandbox' });
  assert.equal(sandbox.tier, 'premium');
  assert.equal(sandbox.canUseWeb, false);
});

test('Monthly returns to Free and Annual retains a read-only archive at expiration', () => {
  const monthly = access('monthly', now);
  const annual = access('annual', now);
  assert.equal(monthly.mobileLibrary, 'free');
  assert.equal(monthly.limits.books, 25);
  assert.equal(monthly.canChangeBooks, true);
  assert.equal(annual.mobileLibrary, 'annual-read-only');
  assert.equal(annual.canChangeBooks, false);
  assert.equal(annual.limits, null);
  for (const record of [monthly, annual]) {
    assert.equal(record.canExportFullCollectionCsv, true);
    assert.equal(record.canUseWeb, false);
    assert.deepEqual(record.premiumFeatures, []);
  }
});

test('A payment notice describes active recurring access and cannot extend it', () => {
  const issue = {source:'billing',inGracePeriod:true};
  for (const store of ['app-store','google-play']) {
    const current = {...issue,store};
    for (const kind of ['monthly','annual']) {
      const due = access(kind,now+1,current);
      assert.equal(due.graceStore,store);
      assert.equal(due.paidThroughMs,now+1);
      assert.equal(due.canUseWeb,true);
      assert.equal(access(kind,now,current).graceStore,undefined);
      assert.equal(access(kind,now,current).tier,'free');
      assert.equal(access(kind,now+1,{...current,environment:'sandbox'}).graceStore,undefined);
      assert.equal(access(kind,now+1,{...current,revoked:true}).graceStore,undefined);
      assert.equal(access(kind,now+1,{...current,inGracePeriod:false}).graceStore,undefined);
    }
    assert.equal(access('lifetime',null,current).graceStore,undefined);
  }
});

test('Unknown, incomplete or revoked records grant no paid access', () => {
  for (const record of [
    access('monthly'), access('annual', '1800000000001'), access('unknown', now + 1),
    access('lifetime', undefined, { revoked: true }),
    access('lifetime', undefined, { store: 'unknown' }),
  ]) {
    assert.equal(record.mobileLibrary, 'free');
    assert.equal(record.canUseWeb, false);
    assert.equal(record.canExportFullCollectionCsv, false);
  }
});

test('all Firebase deployment packages use the same subscription policy', () => {
  const server = fs.readFileSync(path.join(__dirname, 'subscription-access.js'));
  const push = fs.readFileSync(path.join(__dirname, '../functions-push/subscription-access.js'));
  const pricing = fs.readFileSync(path.join(__dirname, '../functions-pricing/subscription-access.js'));
  assert.deepEqual(server, push);
  assert.deepEqual(server, pricing);
});
