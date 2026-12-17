'use strict';

// Android's Apple OAuth API links against its native Firebase user. Mint only
// the caller's own short-lived session; never create or merge an account.
async function nativeAccountSession(request, {auth, db, fail, project, now = Date.now}) {
  if (project() !== 'thousandth-chapter-dev') fail('failed-precondition', 'Development project only.');
  const session = request.auth;
  if (!session?.uid) fail('unauthenticated', 'Sign in before connecting a sign-in method.');
  const input = request.data;
  if (!input || input.provider !== 'apple.com' || !['link', 'unlink'].includes(input.purpose) ||
      Object.keys(input).some(key => !['provider', 'purpose', 'removeProvider'].includes(key))) {
    fail('invalid-argument', 'Unsupported account operation.');
  }
  const timestamp = now(), authTime = Number(session.token?.auth_time) * 1000;
  if (!Number.isFinite(authTime) || authTime > timestamp + 60000 || timestamp - authTime > 300000) {
    fail('failed-precondition', 'Sign out and sign in again, then retry this account change.');
  }
  const origin = session.token?.firebase?.sign_in_provider;
  if (!['password', 'google.com', 'apple.com', 'facebook.com'].includes(origin)) {
    fail('permission-denied', 'Sign in with an existing account method before changing connected methods.');
  }
  const user = await auth.getUser(session.uid);
  if (user.multiFactor?.enrolledFactors?.length) {
    fail('failed-precondition', 'This secure native bridge does not support accounts with multi-factor authentication. Your account has not been changed.');
  }
  const validAfter = Date.parse(user.tokensValidAfterTime);
  if (user.disabled || !user.emailVerified || session.token.email_verified !== true || !user.email ||
      session.token.email?.toLowerCase() !== user.email.toLowerCase() ||
      !Number.isFinite(validAfter) || authTime < validAfter) {
    fail('permission-denied', 'A current verified account is required.');
  }
  const methods = new Set(user.providerData.map(provider => provider.providerId));
  if (input.purpose === 'link' && (methods.has('apple.com') || input.removeProvider !== undefined)) {
    fail('failed-precondition', 'Apple is already connected or the operation changed.');
  }
  if (input.purpose === 'unlink' && (!methods.has('apple.com') || input.removeProvider === 'apple.com' ||
      !['password', 'google.com', 'facebook.com'].includes(input.removeProvider) || !methods.has(input.removeProvider))) {
    fail('failed-precondition', 'Keep and verify an existing Apple sign-in method.');
  }
  await db.runTransaction(async transaction => {
    const approval = db.doc('approvedUsers/' + session.uid), limit = db.doc('nativeAccountSessionLimits/' + session.uid);
    const [grant, prior] = await Promise.all([transaction.get(approval), transaction.get(limit)]);
    if (grant.data()?.enabled !== true || (grant.data()?.deleting !== undefined && grant.data()?.deleting !== false)) fail('permission-denied', 'An active approved account is required.');
    const previous = prior.data(), sameWindow = Number.isFinite(previous?.startedAt) && timestamp - previous.startedAt < 60000;
    const count = sameWindow ? Number(previous.count) || 0 : 0;
    if (count >= 6) fail('resource-exhausted', 'Please wait a minute before trying again.');
    transaction.set(limit, {startedAt: sameWindow ? previous.startedAt : timestamp, count: count + 1});
  });
  // No caller-supplied UID or additional claims are passed to the signer.
  const token = await auth.createCustomToken(session.uid);
  return {uid: session.uid, token};
}

module.exports = {nativeAccountSession};
