'use strict';

const {OWNER_UID} = require('./beta-owner');
const {ownerApprovedRoster,ownerPendingInvite}=require('./beta-auth-admission');
const {stageInitialBetaLifetime}=require('./beta-lifetime');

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
    const requestRef=db.doc('accessRequests/'+session.uid);
    const pending=(await tx.get(requestRef)).data();
    const requestAccess=()=>{if(request.data?.requestAccess!==true)return {status:'unlisted'};if(pending?.status==='declined')return {status:'declined'};if(!pending)tx.set(requestRef,{email,status:'pending',requestedAt:timestamp(),ownerAlertPending:true});return {status:'pending'}};
    const approvedRoster=ownerApprovedRoster(roster,email);
    let legacyRef;
    if (!approvedRoster) {
      // A claimed/withdrawn approval must not be reused, including via an old invitation.
      if (roster) return requestAccess();
      legacyRef = db.doc('invitations/' + email);
      const invite = (await tx.get(legacyRef)).data();
      if (!ownerPendingInvite(invite,email,Date.now())) return requestAccess();
    }
    await stageInitialBetaLifetime(tx,db,session.uid);
    if(approvedRoster)tx.update(rosterRef, {status:'claimed', claimedUid:session.uid, claimedAt:timestamp()});
    else tx.update(legacyRef, {status:'accepted', acceptedUid:session.uid, acceptedAt:timestamp()});
    if(pending?.status==='pending')tx.update(requestRef,{status:'approved',reviewedAt:timestamp(),reviewedBy:OWNER_UID,ownerAlertPending:false});
    tx.set(access, {enabled:true, email, joinedAt:timestamp()});
    return {status:'accepted'};
  });
}

module.exports = {claimTesterApproval};
