'use strict';

const {OWNER_UID} = require('./beta-owner');
const {FEATURE_DOCUMENT, LOGIN_KEYS, PROVIDER_FLAGS, validFlags, featureState} = require('./feature-availability-state');

function hasEnabledMethod(user, flags) {
  return Array.isArray(user.providerData) && user.providerData.some(provider =>
    Object.hasOwn(PROVIDER_FLAGS, provider?.providerId) && flags[PROVIDER_FLAGS[provider.providerId]] === true);
}

function featureAvailabilityService({auth, db, fail, timestamp, scanTimeoutMs = 15000}) {
  const reference = db.doc(FEATURE_DOCUMENT);
  const unavailable = () => fail('unavailable', 'Feature availability could not be verified. No settings were changed.');

  async function read() {
    try { return featureState((await reference.get()).data()); }
    catch { return unavailable(); }
  }

  async function inspectAccounts(previous, next) {
    const owner = await auth.getUser(OWNER_UID);
    if (!owner || owner.disabled || !hasEnabledMethod(owner, next)) return 'owner';
    if (!LOGIN_KEYS.some(key => previous[key] && !next[key])) return null;

    // listUsers uses the existing Auth read identity. A denied or incomplete
    // scan blocks the change; no permission is requested or granted here.
    const seenTokens = new Set();
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      if (!page || !Array.isArray(page.users)) throw new Error('Invalid account inspection response.');
      for (const user of page.users) {
        if (!user || typeof user.uid !== 'string' || !Array.isArray(user.providerData)) {
          throw new Error('Incomplete account inspection response.');
        }
        // An already unavailable or disabled account must not prevent an
        // unrelated setting change. Protect every account losing its last
        // currently enabled method, including accounts awaiting approval.
        if (!user.disabled && hasEnabledMethod(user, previous) && !hasEnabledMethod(user, next)) return 'member';
      }
      pageToken = page.pageToken;
      if (pageToken !== undefined && (typeof pageToken !== 'string' || !pageToken || seenTokens.has(pageToken))) {
        throw new Error('Invalid account inspection cursor.');
      }
      if (pageToken) seenTokens.add(pageToken);
    } while (pageToken);
    return null;
  }

  async function verifyNoLockout(previous, next) {
    let timer, blocked;
    try {
      blocked = await Promise.race([
        inspectAccounts(previous, next),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Account inspection timed out.')), scanTimeoutMs); })
      ]);
    } catch { return unavailable(); }
    finally { clearTimeout(timer); }
    if (blocked === 'owner') {
      fail('failed-precondition', 'Keep at least one enabled sign-in method connected to the owner account.');
    }
    if (blocked === 'member') {
      fail('failed-precondition', 'An existing account would lose its last enabled sign-in method. Keep that method enabled until another is connected.');
    }
  }

  async function save(data) {
    if (!data || Object.keys(data).some(key => !['flags', 'expectedRevision'].includes(key)) ||
        !validFlags(data.flags) || !Number.isSafeInteger(data.expectedRevision) || data.expectedRevision < 0) {
      fail('invalid-argument', 'Provide all five feature flags and the current revision.');
    }
    if (!LOGIN_KEYS.some(key => data.flags[key])) {
      fail('failed-precondition', 'Keep at least one sign-in method enabled.');
    }
    const initial = await read();
    if (initial.revision !== data.expectedRevision) fail('aborted', 'Feature settings changed. Refresh and review them before saving.');
    const nextFlags = {...data.flags};
    if (JSON.stringify(initial.flags) === JSON.stringify(featureState({flags: nextFlags, revision: 0}).flags)) return initial;
    await verifyNoLockout(initial.flags, nextFlags);

    return db.runTransaction(async transaction => {
      let current;
      try { current = featureState((await transaction.get(reference)).data()); }
      catch { return unavailable(); }
      if (current.revision !== data.expectedRevision || JSON.stringify(current.flags) !== JSON.stringify(initial.flags)) {
        fail('aborted', 'Feature settings changed. Refresh and review them before saving.');
      }
      if (current.revision === Number.MAX_SAFE_INTEGER) fail('failed-precondition', 'The feature revision cannot be advanced.');
      const next = featureState({flags: nextFlags, revision: current.revision + 1});
      transaction.set(reference, {...next, updatedBy: OWNER_UID, updatedAt: timestamp()});
      return next;
    });
  }

  return {read, save};
}

module.exports = {featureAvailabilityService, hasEnabledMethod};
