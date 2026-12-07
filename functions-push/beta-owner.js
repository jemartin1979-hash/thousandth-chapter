'use strict';

// This is the owner UID already pinned in the separate administration service.
const OWNER_UID = '8VwXmPywiwNV4Gnun34s3yBMP6U2';
const OWNER_EMAIL = 'jemartin1979@gmail.com';
const OWNERS_EMAIL = email => typeof email === 'string' && email.toLowerCase() === OWNER_EMAIL;
async function requireOwner(request, {auth, db, fail}) {
  const session = request.auth;
  if (session?.uid !== OWNER_UID || session.token.email_verified !== true || !OWNERS_EMAIL(session.token.email)) {
    fail('permission-denied', 'Beta administration requires the verified owner account.');
  }
  const [live, approval] = await Promise.all([auth.getUser(OWNER_UID), db.doc('approvedUsers/' + OWNER_UID).get()]);
  const validAfter = Date.parse(live.tokensValidAfterTime);
  if (live.disabled || !live.emailVerified || !OWNERS_EMAIL(live.email) || approval.data()?.enabled !== true ||
      !Number.isFinite(validAfter) || !(Number(session.token.auth_time) * 1000 >= validAfter)) {
    fail('permission-denied', 'Sign in again with the verified owner account.');
  }
}
async function testerByEmail(auth, email) {
  try { return await auth.getUserByEmail(email); }
  catch (e) { if (e.code === 'auth/user-not-found') return null; throw e; }
}
module.exports={OWNER_UID, OWNERS_EMAIL, requireOwner, testerByEmail};
