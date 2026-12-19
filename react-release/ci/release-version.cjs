'use strict';
const VERSION = /^\d+\.\d+\.\d+$/;
function verifiedReleaseVersion(expected, expo) {
  if (typeof expected !== 'string' || !VERSION.test(expected)) throw Error('Expected release version must be explicitly pinned as X.Y.Z');
  if (expo?.version !== expected) throw Error('Pinned release version does not match app.json');
  return expected;
}
if (require.main === module) {
  try { console.log(verifiedReleaseVersion(process.env.TTC_EXPECTED_RELEASE_VERSION, require('../app.json').expo)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {verifiedReleaseVersion};
