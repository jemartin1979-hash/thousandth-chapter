const {readMaintenance,writeMaintenance}=require('./maintenance');
'use strict';
const {OWNER_UID,OWNERS_EMAIL,requireOwner,testerByEmail}=require('./beta-owner');
const {randomUUID,createHash}=require('node:crypto');
const {featureAvailabilityService}=require('./feature-availability');
const {publicProfile}=require('./connections');
const {memberActivity,lastBookActivity}=require('./member-details');
const {stageInitialBetaLifetime}=require('./beta-lifetime');
const {readPlans, memberPlan, countPlans, setMemberPlan} = require('./admin-plans');
const {bookCount,removeRevoked}=require('./remove-revoked');
const modes = ['closed', 'invite', 'open'];
const emailPattern = /^[a-z0-9.!#$%&'*+=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i;

function validatedEmail(raw, fail) {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email) || OWNERS_EMAIL(email)) fail('invalid-argument', 'Choose a valid tester email.');
  return email;
}
function betaService({auth, db, fail, timestamp, documentId, deleteField}) {
  const registration = db.doc('appConfig/registration');
  const invitations = db.collection('invitations');
  const requests = db.collection('accessRequests');
  const grant = uid => db.doc('approvedUsers/' + uid);

  return async function handle(request) {
    const {action, ...data} = request.data || {};
    if (action === 'getFeatureAvailability') {
      if (Object.keys(data).length) fail('invalid-argument', 'Feature availability accepts no account or setting parameters.');
      return featureAvailabilityService({auth, db, fail, timestamp}).read();
    }
    await requireOwner(request, {auth, db, fail});
    if(action==='reviewLibraryFields'||action==='removeLibraryField')return require('./copyright-review').copyrightReview({db,fail,timestamp,deleteField},request);
    if(action==='getBookProviders'||action==='setBookProviders'||action==='providerImpact'||action==='providerHistory')return require('./provider-admin').providerAdmin({db,fail,timestamp},request.auth.uid,action,data);
    if(action==='getMaintenance'){if(Object.keys(data).length)fail('invalid-argument','No parameters accepted.');return readMaintenance(db);}
    if(action==='setMaintenance')return writeMaintenance(db,data,fail,timestamp);
    if (action === 'removeRevoked') return removeRevoked({auth,db,fail},request,validatedEmail(data.email,fail));
    if(action==='libraryDownloads'){
      if(Object.keys(data).length)fail('invalid-argument','No account parameters accepted.');
      const {docs}=await db.collection('libraryDownloadReportsV1').orderBy('received','desc').limit(25).get();
      const identities=docs.length?await auth.getUsers(docs.map(d=>({uid:d.id}))):{users:[]};
      const names=new Map(identities.users.map(u=>[u.uid,u.email||u.displayName]));
      const events=docs.flatMap(d=>(d.data().events||[]).slice(0,20).map(e=>({...e,account:names.get(d.id)||'Account …'+d.id.slice(-6)})));
      return {events:events.sort((a,b)=>b.received-a.received)};
    }
    if(action==='membershipReport'){
      if(Object.keys(data).length)fail('invalid-argument','Membership report accepts no parameters.');
      return countPlans({db,documentId,auth},true);
    }
    if (action === 'planCounts') return countPlans({db, documentId});
    if (action === 'setMemberPlan') return setMemberPlan({db, auth, fail, timestamp}, data);
    if (action === 'setFeatureAvailability') return featureAvailabilityService({auth, db, fail, timestamp}).save(data);
    const jobId='beta-approval-'+createHash('sha256').update(randomUUID()).digest('hex');
    const mail=(tx,email)=>tx.set(db.doc('adminEmailIssues/'+jobId),{type:'betaApproval',email,approvedBy:OWNER_UID,status:'pending',createdAt:Date.now(),attempt:0,nextAttempt:Date.now()+600000});
    if (action === 'approveTesterEmail' || action === 'approveTesterEmailOnce' || action === 'removeTesterEmail') {
      const email = validatedEmail(data.email, fail);
      const rosterRef = db.doc('betaTesterRoster/' + email);
      return db.runTransaction(async tx => {
        const entry = (await tx.get(rosterRef)).data();
        // New private-console action: exact, transactional duplicate check over
        // both the current roster and legacy invitation records (not a page of
        // results). There is no resend or reactivation through this action.
        if (action === 'approveTesterEmailOnce') {
          if (entry) return {status:'alreadyInvited', reason:entry.status || 'previousApproval'};
          const prior = (await tx.get(invitations.doc(email))).data();
          if (prior?.createdBy === OWNER_UID) return {status:'alreadyInvited', reason:prior.status || 'previousInvitation'};
        }
        if (entry?.status === 'claimed') fail('failed-precondition', 'This tester has joined. Use App Access to manage the account.');
        if (action === 'removeTesterEmail') {
          const legacyRef = invitations.doc(email);
          const legacy = (await tx.get(legacyRef)).data();
          if (entry?.status === 'approved') tx.update(rosterRef, {status:'removed', updatedAt:timestamp()});
          if (legacy?.createdBy === OWNER_UID && ['pending','beta-paused'].includes(legacy.status)) {
            tx.update(legacyRef, {status:'revoked', revokedBy:OWNER_UID, revokedAt:timestamp()});
          }
          return {status:'removed'};
        }
        if (entry?.status !== 'approved') {
          tx.set(rosterRef, {email, status:'approved', approvedBy:OWNER_UID, updatedAt:timestamp()});
          mail(tx,email);
        }
        return {status:'approved'};
      });
    }
    if (action === 'members') {
      const cursor = typeof data.after === 'string' ? data.after : '';
      if (cursor.length > 128 || cursor.includes('/')) fail('invalid-argument','Invalid page.');
      let query = db.collection('approvedUsers').orderBy(documentId());
      if (cursor) query = query.startAfter(cursor);
      const page = await query.limit(51).get();
      const docs = page.docs.slice(0, 50);
      const lookup = docs.length ? await auth.getUsers(docs.map(doc=>({uid:doc.id}))).catch(()=>({users:[]})) : {users:[]};
      const identities = new Map(lookup.users.map(u => [u.uid,u]));
      // Only the verified owner can reach this branch. Fetch the displayed
      // page by approved UID and never send preferences or book details.
      const [profileResult, planResult] = await Promise.allSettled([
        docs.length ? db.getAll(
        ...docs.map(doc=>db.doc('users/'+doc.id+'/preferences/library')),
        {fieldMask:['userProfile.firstName','userProfile.lastName','userProfile.photo','onboardingComplete','profileSetupSkipped','librarySetupSkipped']}
        ) : [],
        readPlans(db, docs)
      ]);
      const [counts,lastBooks]=await Promise.all([Promise.all(docs.map(doc=>bookCount(db,doc.id))),Promise.all(docs.map(doc=>lastBookActivity(db,doc.id)))]);
      const profiles = profileResult.value || [], now = Date.now();
      const byPath = new Map(profiles.map(snap=>[snap.ref.path,snap.data()]));
      return {profilesUnavailable:profileResult.status === 'rejected', members:docs.map((doc,index) => {
        const member=doc.data(), live=identities.get(doc.id), email=live?.email || member.email || '', prefs=profileResult.status==='fulfilled'?(byPath.get('users/'+doc.id+'/preferences/library')||{}):null;
        return {uid:doc.id,email,bookCount:counts[index],deleting:!!member.deleting,enabled:member.enabled===true,
          subscription:planResult.value ? memberPlan(doc,email,planResult.value(doc.id),now) : null,
          profile:publicProfile(prefs?.userProfile),
          ...memberActivity(member,live,prefs,counts[index],lastBooks[index]),
          owner:doc.id===OWNER_UID,restorable:member.enabled===false && member.betaRevokedBy===OWNER_UID};
      }), next:page.size>50 ? docs.at(-1).id : ''};
    }
    if (action === 'suspendMember' || action === 'restoreMember') {
      const uid=data.uid;
      if (typeof uid!=='string'||!uid.length||uid.length>128||uid.includes('/')||uid===OWNER_UID) fail('invalid-argument','Invalid tester.');
      const live=await auth.getUser(uid);
      if(!live.email || live.email.toLowerCase() !== String(data.email || '').toLowerCase()) fail('failed-precondition','Tester identity changed. Refresh the list.');
      const invite=invitations.doc(validatedEmail(live.email,fail)), member=grant(uid);
      return db.runTransaction(async tx=>{
        const [access,entry,config]=await Promise.all([tx.get(member),tx.get(invite),tx.get(registration)]);
        const record=access.data(), invitation=entry.data(), restore=action==='restoreMember';
        if(!record||record.deleting)fail('failed-precondition','Tester access no longer exists.');
        if(restore && (record.enabled!==false || record.betaRevokedBy!==OWNER_UID || live.disabled || !live.emailVerified || config.data()?.mode==='closed')) {
          fail('failed-precondition','This account cannot be restored in the current state.');
        }
        if(!restore && record.enabled!==true)fail('failed-precondition','Tester access is already disabled.');
        tx.update(member,{email:live.email.toLowerCase(),enabled:restore,betaRevokedBy:restore?null:OWNER_UID,betaAccessChangedAt:timestamp()});
        if(invitation?.acceptedUid===uid && ['accepted','revoked'].includes(invitation.status)) {
          tx.update(invite,{status:restore?'accepted':'revoked',betaAccessChangedAt:timestamp()});
        }
        return {status:restore?'accepted':'revoked'};
      });
    }
    if (action === 'list') {
      const cursor = data.after ? validatedEmail(data.after, fail) : '';
      let query = invitations.where('createdBy', '==', OWNER_UID).orderBy(documentId());
      if (cursor) query = query.startAfter(cursor);
      const [config, page, pending, roster] = await Promise.all([
        registration.get(), query.limit(51).get(), requests.where('status', '==', 'pending').limit(50).get(),db.collection('betaTesterRoster').where('status','==','approved').limit(100).get()
      ]);
      const entries = page.docs.slice(0, 50).map(doc => {
        const row = doc.data();
        return {email: doc.id, status: ['pending','beta-paused'].includes(row.status) && row.expiresAt <= Date.now() ? 'expired' : row.status === 'beta-paused' ? 'paused' : row.status,
          platforms: row.platforms || ['web'], emailStatus: row.delivery?.status || 'unknown', hasAccount: Boolean(row.acceptedUid)};
      });
      return {mode: config.data()?.mode || 'invite', testerInviteDeduplicationVersion:1, entries, next: page.size > 50 ? entries.at(-1).email : '',
        roster:roster.docs.map(doc=>({email:doc.id,status:doc.data().status})),requests: pending.docs.map(doc => ({uid: doc.id, email: doc.data().email}))};
    }
    if (action === 'mode') {
      if (!modes.includes(data.mode)) fail('invalid-argument', 'Invalid registration mode.');
      await db.runTransaction(async tx => {
        const current = (await tx.get(registration)).data()?.mode || 'invite';
        if (current === data.mode) return;
        if (current !== data.previous) fail('aborted', 'Registration settings changed. Refresh and try again.');
        // Old clients redeem any pending unexpired invitation. Change its state in
        // the same transaction as the mode, so they obey Closed as well.
        if (data.mode === 'closed' || current === 'closed') {
          const closing = data.mode === 'closed';
          const source = closing ? 'pending' : 'beta-paused';
          const snapshot = await tx.get(invitations.where('status', '==', source));
          const changes = snapshot.docs.filter(doc => doc.data().expiresAt > Date.now());
          if (changes.length > 490) fail('resource-exhausted', 'Too many active invitations to switch registration atomically. No changes were applied.');
          for (const doc of changes) tx.update(doc.ref, {status:closing ? 'beta-paused' : 'pending'});
        }
        tx.set(registration, {mode: data.mode, updatedBy: OWNER_UID, updatedAt: timestamp()}, {merge: true});
      });
      return {status: data.mode};
    }
    if (!['approve', 'revoke', 'decline'].includes(action)) fail('invalid-argument', 'Unknown beta management action.');
    const email = validatedEmail(data.email, fail);
    const invite = invitations.doc(email);
    const user = await testerByEmail(auth, email);
    if (user?.uid === OWNER_UID) fail('permission-denied', 'Owner access is protected.');
    const access = user && grant(user.uid);
    const joinRequest = user && requests.doc(user.uid);
    return db.runTransaction(async tx => {
      const [inviteSnap, configSnap, approvalSnap, requestSnap] = await Promise.all([
        tx.get(invite), tx.get(registration), access && tx.get(access), joinRequest && tx.get(joinRequest)
      ]);
      const row = inviteSnap.data(), record = approvalSnap?.data(), pending = requestSnap?.data();
      const ownerInvite = row?.createdBy === OWNER_UID;
      const activeInvite = ownerInvite && row.status === 'pending' && row.expiresAt > Date.now();
      const pendingRequest = data.uid && data.uid === user?.uid && pending?.status === 'pending' && pending.email === email;
      if(record?.deleting)fail('failed-precondition','Account deletion is in progress.');
      if (action === 'decline') {
        if (!pendingRequest) fail('failed-precondition', 'The request is no longer pending.');
        tx.update(joinRequest, {status:'declined', reviewedAt:timestamp(), reviewedBy:OWNER_UID});
        return {status:'declined'};
      }
      if (action === 'approve') {
        if (configSnap.data()?.mode === 'closed') fail('failed-precondition', 'Registration is closed.');
        if (!user || user.disabled || !user.emailVerified) fail('failed-precondition', 'The tester must sign in and verify this email first.');
        const restore = ownerInvite && row.status === 'revoked' && row.acceptedUid === user.uid && record?.betaRevokedBy === OWNER_UID;
        if (!pendingRequest && !activeInvite && !restore) fail('failed-precondition', 'No active invitation or request exists.');
        if (record?.enabled === false && !restore) fail('failed-precondition', 'This account is suspended.');
        if (record?.enabled === true && !(ownerInvite && row.acceptedUid === user.uid)) fail('failed-precondition', 'This user already has access.');
        if (!record) await stageInitialBetaLifetime(tx,db,user.uid);
        if (!record?.enabled) tx.set(access, {enabled:true, email, joinedAt:record?.joinedAt || timestamp(), betaRevokedBy:null}, {merge:true});
        if (pendingRequest) tx.update(joinRequest, {status:'approved', reviewedAt:timestamp(), reviewedBy:OWNER_UID,ownerAlertPending:false});
        if(!record?.enabled)mail(tx,email);
        tx.set(invite, {createdBy:OWNER_UID, email, status:'accepted', acceptedUid:user.uid, acceptedAt:timestamp(),
          platforms:ownerInvite ? row.platforms || ['web'] : ['web']}, {merge:true});
        return {status:'accepted'};
      }
      if (!ownerInvite || !['pending','beta-paused','accepted','revoked'].includes(row.status)) fail('failed-precondition', 'Invitation unavailable.');
      if (row.status === 'accepted') {
        if (!user || row.acceptedUid !== user.uid || (record?.email && record.email.toLowerCase() !== email)) {
          fail('failed-precondition', 'The tester account changed. Refresh the list.');
        }
        if (record?.enabled) tx.update(access, {enabled:false, betaRevokedBy:OWNER_UID, betaRevokedAt:timestamp()});
      }
      if (row.status !== 'revoked') tx.update(invite, {status:'revoked', revokedBy:OWNER_UID, revokedAt:timestamp()});
      return {status:'revoked'};
    });
  };
}
module.exports={betaService};
