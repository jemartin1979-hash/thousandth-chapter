'use strict';

const {OWNER_UID} = require('./beta-owner');

async function claimTesterApproval(request, {auth, db, fail, timestamp}) {
  const session = request.auth;
  if (!session?.uid) fail('unauthenticated', 'Sign in before opening your library.');
  const user = await auth.getUser(session.uid);
  const email = user.email?.trim().toLowerCase();
  if (user.disabled) return {status:'suspended'};
  if (!email || !user.emailVerified || session.token.email_verified !== true ||
      session.token.email?.toLowerCase() !== email) return {status:'verify'};
  const validAfter = Date.parse(user.tokensValidAfterTime);
  if (!Number.isFinite(validAfter) || !(Number(session.token.auth_time) * 1000 >= validAfter)) {
    fail('unauthenticated', 'Sign in again to continue.');
  }
  if (email.includes('/') || email.length > 254) return {status:'unlisted'};
  const access = db.doc('approvedUsers/' + session.uid);
  const rosterRef = db.doc('betaTesterRoster/' + email);
  return db.runTransaction(async tx => {
    const [grant, config] = await Promise.all([tx.get(access), tx.get(db.doc('appConfig/registration'))]);
    if (grant.exists) return {status:grant.data().enabled === true ? 'accepted' : 'suspended'};
    if (config.data()?.mode === 'closed') return {status:'closed'};
    const roster = (await tx.get(rosterRef)).data();
    if (roster?.status === 'approved' && roster.approvedBy === OWNER_UID && roster.email === email) {
      tx.update(rosterRef, {status:'claimed', claimedUid:session.uid, claimedAt:timestamp()});
    } else {
      // A claimed/withdrawn approval must not be reused, including via an old invitation.
      if (roster) return {status:'unlisted'};
      const legacyRef = db.doc('invitations/' + email);
      const invite = (await tx.get(legacyRef)).data();
      if (invite?.status !== 'pending' || !(invite.expiresAt > Date.now())) return {status:'unlisted'};
      tx.update(legacyRef, {status:'accepted', acceptedUid:session.uid, acceptedAt:timestamp()});
    }
    tx.set(access, {enabled:true, email, joinedAt:timestamp()});
    return {status:'accepted'};
  });
}

module.exports = {claimTesterApproval};
