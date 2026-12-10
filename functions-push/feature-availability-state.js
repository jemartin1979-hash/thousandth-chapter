'use strict';

// Kept identical in the isolated pricing source; neither codebase exposes this
// Firestore document directly to clients.
const FEATURE_DOCUMENT = 'appConfig/featureAvailability';
const DEFAULT_FLAGS = Object.freeze({
  emailPassword: true, google: true, apple: true, facebook: false, replacementLookup: false
});
const FLAG_KEYS = Object.freeze(Object.keys(DEFAULT_FLAGS));
const LOGIN_KEYS = Object.freeze(['emailPassword', 'google', 'apple', 'facebook']);
const PROVIDER_FLAGS = Object.freeze({
  password: 'emailPassword', 'google.com': 'google', 'apple.com': 'apple', 'facebook.com': 'facebook'
});

function validFlags(flags) {
  return flags !== null && typeof flags === 'object' && !Array.isArray(flags) &&
    Object.keys(flags).length === FLAG_KEYS.length &&
    FLAG_KEYS.every(key => Object.hasOwn(flags, key) && typeof flags[key] === 'boolean');
}

function featureState(record) {
  if (record === undefined) return {flags: {...DEFAULT_FLAGS}, revision: 0};
  if (!record || !validFlags(record.flags) || !Number.isSafeInteger(record.revision) || record.revision < 0) {
    throw new Error('Feature availability state is invalid.');
  }
  return {flags: Object.fromEntries(FLAG_KEYS.map(key => [key, record.flags[key]])), revision: record.revision};
}

module.exports = {FEATURE_DOCUMENT, DEFAULT_FLAGS, FLAG_KEYS, LOGIN_KEYS, PROVIDER_FLAGS, validFlags, featureState};
