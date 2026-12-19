'use strict';
const assert = require('node:assert/strict');
const {verifiedReleaseVersion} = require('./release-version.cjs');
const {expo} = require('../app.json');
assert.equal(verifiedReleaseVersion(expo.version, expo), expo.version);
assert.equal(verifiedReleaseVersion('1.25.4', {version:'1.25.4'}), '1.25.4');
assert.equal(verifiedReleaseVersion('2.0.0', {version:'2.0.0'}), '2.0.0');
for (const candidate of [undefined, '', '1.25.3-rc.1', '1.25.4/../../x', '1.25.4\n']) {
  assert.throws(() => verifiedReleaseVersion(candidate, {version:candidate}), /explicitly pinned/);
}
assert.throws(() => verifiedReleaseVersion('1.25.3', {version:'1.25.4'}), /does not match/);
console.log('PASS explicit release version: exact source match, missing, malformed, path and stale pin rejected');
