'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {betaService} = require('../functions-push/beta');
const {featureAvailabilityService} = require('../functions-push/feature-availability');
const {FEATURE_DOCUMENT, DEFAULT_FLAGS} = require('../functions-push/feature-availability-state');
const {OWNER_UID} = require('../functions-push/beta-owner');
const fail = (code, message) => { throw Object.assign(new Error(message), {code}); };
const session = {uid: OWNER_UID, token: {email_verified: true, email: 'jemartin1979@gmail.com', auth_time: 1800000000}};
const user = (uid, providers, extra = {}) => ({uid, disabled: false, providerData: providers.map(providerId => ({providerId})), ...extra});

function setup() {
  const rows = new Map([['approvedUsers/' + OWNER_UID, {enabled: true}]]);
  const owner = user(OWNER_UID, ['password', 'google.com'], {
    email: 'jemartin1979@gmail.com', emailVerified: true, tokensValidAfterTime: '2024-01-01T00:00:00Z'
  });
  const accounts = [owner];
  const calls = [];
  const auth = {
    getUser: async uid => { calls.push(['getUser', uid]); return accounts.find(account => account.uid === uid); },
    listUsers: async (size, token) => {
      calls.push(['listUsers', size, token]);
      const start = Number(token || 0), page = accounts.slice(start, start + size);
      return {users: page, ...(start + size < accounts.length ? {pageToken: String(start + size)} : {})};
    }
  };
  const reference = value => ({path: value, get: async () => ({data: () => rows.get(value)})});
  let queue = Promise.resolve();
  const db = {
    doc: reference,
    collection: name => ({doc: key => reference(name + '/' + key)}),
    runTransaction: callback => {
      const operation = queue.then(async () => {
        const writes = [];
        const result = await callback({get: ref => ref.get(), set: (ref, data) => writes.push([ref.path, data])});
        for (const [key, value] of writes) rows.set(key, value);
        return result;
      });
      queue = operation.catch(() => {});
      return operation;
    }
  };
  const deps = {auth, db, fail, timestamp: () => 'server-timestamp', documentId: () => '__name__'};
  const service = betaService(deps);
  const call = (data, caller = session) => service({auth: caller, data});
  const save = (changes, revision = 0, caller = session) => call({action: 'setFeatureAvailability', flags: {...DEFAULT_FLAGS, ...changes}, expectedRevision: revision}, caller);
  return {rows, owner, accounts, calls, auth, db, deps, call, save};
}

test('public availability returns only sanitized flags and revision, without Auth reads', async () => {
  const f = setup();
  assert.deepEqual(await f.call({action: 'getFeatureAvailability'}, null), {flags: {...DEFAULT_FLAGS}, revision: 0});
  assert.deepEqual(f.calls, []);
  f.rows.set(FEATURE_DOCUMENT, {flags: {...DEFAULT_FLAGS, facebook: true}, revision: 4,
    updatedBy: OWNER_UID, updatedAt: 'private', credentials: 'must-not-leak', accounts: ['private']});
  const response = await f.call({action: 'getFeatureAvailability'}, null);
  assert.deepEqual(response, {flags: {...DEFAULT_FLAGS, facebook: true}, revision: 4});
  assert.deepEqual(Object.keys(response).sort(), ['flags', 'revision']);
  await assert.rejects(f.call({action: 'getFeatureAvailability', uid: OWNER_UID}, null), {code: 'invalid-argument'});
});

test('all feature writes and previous administration actions retain the verified owner gate', async () => {
  const f = setup();
  for (const caller of [null, {...session, uid: 'other'}, {...session, token: {...session.token, email_verified: false}},
    {...session, token: {...session.token, email: 'other@example.com'}}, {...session, token: {...session.token, auth_time: 1}}]) {
    await assert.rejects(f.save({facebook: true}, 0, caller), {code: 'permission-denied'});
  }
  await assert.rejects(f.call({action: 'members'}, null), {code: 'permission-denied'});
  await assert.rejects(f.call({action: 'mode', mode: 'open', previous: 'invite'}, null), {code: 'permission-denied'});
  f.owner.disabled = true;
  await assert.rejects(f.save({facebook: true}), {code: 'permission-denied'});
  f.owner.disabled = false;
  f.rows.set('approvedUsers/' + OWNER_UID, {enabled: false});
  await assert.rejects(f.save({facebook: true}), {code: 'permission-denied'});
  assert.equal(f.rows.has(FEATURE_DOCUMENT), false);
});

test('only the complete boolean allowlist and an integer expected revision are accepted', async () => {
  const f = setup();
  const valid = {action: 'setFeatureAvailability', flags: {...DEFAULT_FLAGS, facebook: true}, expectedRevision: 0};
  for (const edit of [
    value => { delete value.flags.apple; }, value => { value.flags.extra = false; },
    value => { value.flags.facebook = 'true'; }, value => { value.flags = null; },
    value => { value.flags = []; }, value => { value.expectedRevision = -1; },
    value => { value.expectedRevision = '0'; }, value => { value.expectedRevision = 0.5; },
    value => { value.expectedRevision = Number.MAX_SAFE_INTEGER + 1; },
    value => { value.uid = OWNER_UID; }
  ]) {
    const input = structuredClone(valid); edit(input);
    await assert.rejects(f.call(input), {code: 'invalid-argument'});
  }
  await assert.rejects(f.save({emailPassword: false, google: false, apple: false, facebook: false}), {code: 'failed-precondition'});
  assert.equal(f.rows.has(FEATURE_DOCUMENT), false);
});

test('owner changes are versioned; lookup-only/enabling changes do not enumerate other accounts', async () => {
  const f = setup();
  const next = await f.save({replacementLookup: true});
  assert.deepEqual(next, {flags: {...DEFAULT_FLAGS, replacementLookup: true}, revision: 1});
  assert.equal(f.rows.get(FEATURE_DOCUMENT).updatedBy, OWNER_UID);
  assert.equal(f.rows.get(FEATURE_DOCUMENT).updatedAt, 'server-timestamp');
  assert(!f.calls.some(([method]) => method === 'listUsers'));
  await assert.rejects(f.save({facebook: true}, 0), {code: 'aborted'});
  assert.deepEqual(await f.call({action: 'setFeatureAvailability', flags: next.flags, expectedRevision: 1}), next);
});

test('an enabled flag alone cannot replace an actual linked owner sign-in method', async () => {
  const f = setup();
  f.owner.providerData = [{providerId: 'google.com'}];
  await assert.rejects(f.save({google: false, emailPassword: true, apple: true}), {code: 'failed-precondition'});
  assert.equal(f.rows.has(FEATURE_DOCUMENT), false);
});

test('a non-disabled account anywhere in pagination cannot lose its only enabled method', async () => {
  const f = setup();
  for (let i = 0; i < 1000; i++) f.accounts.push(user('password-' + i, ['password']));
  f.accounts.push(user('later-page', ['google.com']));
  await assert.rejects(f.save({google: false}), error => error.code === 'failed-precondition' && !error.message.includes('later-page'));
  assert.deepEqual(f.calls.filter(([method]) => method === 'listUsers').map(([, size, token]) => [size, token]), [[1000, undefined], [1000, '1000']]);
  assert.equal(f.rows.has(FEATURE_DOCUMENT), false);
});

test('disabled and already unavailable accounts do not block a safe method change', async () => {
  const f = setup();
  f.accounts.push(user('disabled', ['google.com'], {disabled: true}));
  f.accounts.push(user('already-off', ['facebook.com']));
  f.accounts.push(user('anonymous', []));
  f.accounts.push(user('alternative', ['google.com', 'password']));
  const next = await f.save({google: false});
  assert.equal(next.flags.google, false);
  assert.equal(next.revision, 1);
});

test('denied, incomplete, cyclic or timed-out Auth scans fail closed without settings writes', async () => {
  for (const listUsers of [
    async () => { throw new Error('permission denied with private metadata'); },
    async () => ({users: [{uid: 'incomplete'}]}),
    async () => ({users: [], pageToken: 'same-cursor'}),
    async () => new Promise(() => {})
  ]) {
    const f = setup(); f.auth.listUsers = listUsers;
    const controls = featureAvailabilityService({...f.deps, scanTimeoutMs: 5});
    await assert.rejects(controls.save({flags: {...DEFAULT_FLAGS, google: false}, expectedRevision: 0}),
      error => error.code === 'unavailable' && !error.message.includes('private metadata'));
    assert.equal(f.rows.has(FEATURE_DOCUMENT), false);
  }
});

test('concurrent saves use a compare-and-swap transaction rather than last-writer-wins', async () => {
  const f = setup();
  const results = await Promise.allSettled([f.save({facebook: true}), f.save({replacementLookup: true})]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'aborted');
  assert.equal(f.rows.get(FEATURE_DOCUMENT).revision, 1);
});

test('a settings change while the account scan is running aborts the stale save', async () => {
  const f = setup();
  f.auth.listUsers = async () => {
    f.rows.set(FEATURE_DOCUMENT, {flags: {...DEFAULT_FLAGS, facebook: true}, revision: 1});
    return {users: f.accounts};
  };
  await assert.rejects(f.save({google: false}), {code: 'aborted'});
  assert.deepEqual(f.rows.get(FEATURE_DOCUMENT), {flags: {...DEFAULT_FLAGS, facebook: true}, revision: 1});
});

test('malformed persisted settings fail closed and isolated codebases share exactly one schema', async () => {
  const f = setup();
  for (const stored of [{flags: {...DEFAULT_FLAGS}, revision: -1}, {flags: {...DEFAULT_FLAGS, facebook: 'true'}, revision: 1}]) {
    f.rows.set(FEATURE_DOCUMENT, stored);
    await assert.rejects(f.call({action: 'getFeatureAvailability'}, null), {code: 'unavailable'});
  }
  assert.equal(fs.readFileSync(path.join(__dirname, '../functions-push/feature-availability-state.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, '../functions-pricing/feature-availability-state.js'), 'utf8'));
});
