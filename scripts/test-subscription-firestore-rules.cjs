const fs = require('node:fs');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, deleteDoc, setDoc, updateDoc, serverTimestamp, writeBatch } = require('firebase/firestore');

(async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-ttc-subscriptions',
    firestore: { rules: fs.readFileSync('firestore.subscriptions.rules', 'utf8') },
  });
  try {
    const active = { store: 'app-store', environment: 'production', plan: 'monthly', revoked: false, paidThroughMs: Date.now()+3600000 };
    const grants = {
      free: null,
      monthly: active,
      annual: { ...active, plan: 'annual' },
      lifetime: { ...active, plan: 'lifetime', paidThroughMs: null },
      tester: { ...active, store:'ttc-beta', plan:'lifetime', source:'billing', paidThroughMs:null },
      compMonth: { ...active, store:'ttc-beta', source:'billing', ownerAssigned:true },
      compYear: { ...active, store:'ttc-beta', source:'billing', ownerAssigned:true, plan:'annual' },
      compExpired: { ...active, store:'ttc-beta', source:'billing', ownerAssigned:true, plan:'annual', paidThroughMs:1 },
      compRevoked: { ...active, store:'ttc-beta', source:'billing', ownerAssigned:true, revoked:true },
      compForged: { ...active, store:'ttc-beta', ownerAssigned:true },
      fakeTester: { ...active, store:'ttc-beta', plan:'lifetime' },
      wrongTesterPlan: { ...active, store:'ttc-beta', source:'billing' },
      expiredMonthly: { ...active, paidThroughMs: 1 },
      expiredAnnual: { ...active, plan: 'annual', paidThroughMs: 1 },
      sandbox: { ...active, environment: 'sandbox' },
      revoked: { ...active, revoked: true },
      suspended: active,
      malformed: { ...active, paidThroughMs: String(active.paidThroughMs) },
    };
    await env.withSecurityRulesDisabled(async ctx => {
      const database = ctx.firestore();
      for (const [uid, entitlement] of Object.entries(grants)) {
        await setDoc(doc(database, 'approvedUsers', uid), { enabled: uid!=='suspended' });
        await setDoc(doc(database, 'users', uid, 'books', 'saved'), { title: 'Saved Book' });
        if (entitlement) await setDoc(doc(database, 'subscriptionEntitlements', uid), entitlement);
      }
    });
    for (const uid of Object.keys(grants)) {
      const database = env.authenticatedContext(uid, { email_verified: true, email: uid+'@example.test' }).firestore();
      const paid = ['monthly','annual','lifetime','tester','compMonth','compYear'].includes(uid);
      const ownAccess = paid ? assertSucceeds : assertFails;
      const record = doc(database, 'users', uid, 'books', 'saved');
      const entitlement = doc(database, 'subscriptionEntitlements', uid);
      await ownAccess(getDoc(record));
      await ownAccess(getDocs(collection(database, 'users', uid, 'books')));
      await ownAccess(setDoc(doc(database, 'users', uid, 'books', 'new'), { title: 'New Book' }));
      await ownAccess(updateDoc(record, { title: 'Edited Book' }));
      await ownAccess(deleteDoc(record));
      const usage = doc(database, 'freeScanUsage', uid);
      const purchase = doc(database,'billingPurchases',uid);
      const log = doc(database,'ownerPlanHistory',uid);
      await assertFails(getDoc(log));
      await assertFails(setDoc(log,{uid}));
      await assertFails(setDoc(entitlement, grants.compMonth));
      await assertFails(getDoc(purchase));
      await assertFails(setDoc(purchase,{uid,store:'ttc-beta'}));
      await assertFails(deleteDoc(purchase));
      await assertFails(getDoc(usage));
      await assertFails(setDoc(usage, {receipts:[]}));
      await assertFails(deleteDoc(usage));
      await assertFails(getDoc(entitlement));
      await assertFails(setDoc(entitlement, active));
      await assertFails(setDoc(doc(database,'ttcMatchBookStateV1','private'),{uid}));
      await assertFails(getDoc(doc(database,'ttcMatchBookStateV1','private')));
      await assertFails(getDocs(collection(database,'ttcMatchBucketsV1','private','members')));
      await assertFails(setDoc(doc(database,'users',uid,'bookChangesV1','fake'),{changedAt:serverTimestamp(),lastSavedAt:serverTimestamp()}));
      await assertFails(getDoc(doc(database, 'users', uid==='monthly'?'annual':'monthly', 'books', 'new')));
    }
    // New nested projection and release overview: no permission rule widening.
    const lifetimeDb=env.authenticatedContext('lifetime',{email_verified:true,email:'lifetime@example.test'}).firestore();
    const sync=doc(lifetimeDb,'users','lifetime','syncHints','sharedV1');
    const arbitrary=doc(lifetimeDb,'users','lifetime','arbitrary','x');
    await assertFails(setDoc(sync,{kind:'access',nonce:'fake'}));
    await assertFails(setDoc(arbitrary,{fake:true}));
    await assertFails(setDoc(doc(lifetimeDb,'users','lifetime','preferences','serverOwned'),{fake:true}));
    await assertSucceeds(setDoc(doc(lifetimeDb,'users','lifetime','preferences','library'),{libraryName:'Test'}));
    await assertSucceeds(setDoc(doc(lifetimeDb,'users','lifetime','readingYears','2026'),{year:2026,parts:1}));
    await assertSucceeds(setDoc(doc(lifetimeDb,'users','lifetime','readingYears','2026','pages','0'),{rows:[]}));
    await assertFails(setDoc(doc(lifetimeDb,'users','lifetime','readingYears','2026','private','0'),{fake:true}));
    const projectionPath='users/lifetime/bookChangesV1/_server/projections/wishlistDiscoveryV2';
    const overviewPath='releaseAlertWatermarksV1/_overviewV2';
    await env.withSecurityRulesDisabled(async ctx=>{
      const database=ctx.firestore();
      await setDoc(doc(database,projectionPath),{version:'00000000-0000-0000-0000-000000000001',rows:[]});
      await setDoc(doc(database,overviewPath),{web:{version:'1.2.3'}});
    });
    await assertSucceeds(getDoc(doc(lifetimeDb,projectionPath)));
    await assertFails(getDoc(doc(env.authenticatedContext('monthly',{email_verified:true,email:'monthly@example.test'}).firestore(),projectionPath)));
    await assertFails(setDoc(doc(lifetimeDb,projectionPath),{rows:[]}));
    await assertFails(updateDoc(doc(lifetimeDb,projectionPath),{rows:[]}));
    await assertFails(deleteDoc(doc(lifetimeDb,projectionPath)));
    await assertFails(getDoc(doc(lifetimeDb,overviewPath)));
    await assertFails(setDoc(doc(lifetimeDb,overviewPath),{forged:true}));
    const feed=await assertSucceeds(getDocs(collection(lifetimeDb,'users','lifetime','bookChangesV1')));
    if(feed.docs.some(d=>d.id==='_server'))throw Error('Nested projection polluted direct feed');
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'subscriptionEntitlements','lifetime'),{revoked:true}));
    await assertFails(getDoc(doc(lifetimeDb,projectionPath)));
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'subscriptionEntitlements','lifetime'),{revoked:false}));
    console.log('PASS: wishlist projection own-readable only, server-written only, absent from direct change feed; revoked access blocked; private release overview denied');
    // The opaque entitlement signal is own-readable, never client-writable,
    // and cannot expose other users' approval or private wishlist markers.
    const signalDb=env.authenticatedContext('lifetime',{email_verified:true,email:'lifetime@example.test'}).firestore();
    const ownApproval=doc(signalDb,'approvedUsers','lifetime');
    await env.withSecurityRulesDisabled(async ctx=>{
      const database=ctx.firestore();
      await updateDoc(doc(database,'approvedUsers','lifetime'),{accessRevisionV1:'a'.repeat(64)});
      await setDoc(doc(database,'wishlistDiscoveryVersionsV1','private'),{version:'00000000-0000-0000-0000-000000000001'});
    });
    const approved=await assertSucceeds(getDoc(ownApproval));
    if(approved.data().accessRevisionV1!=='a'.repeat(64))throw Error('Missing own revision');
    await assertFails(updateDoc(ownApproval,{accessRevisionV1:'b'.repeat(64)}));
    await assertFails(getDoc(doc(signalDb,'approvedUsers','monthly')));
    await assertFails(getDoc(doc(signalDb,'wishlistDiscoveryVersionsV1','private')));
    await assertFails(setDoc(doc(signalDb,'wishlistDiscoveryVersionsV1','private'),{version:'forged'}));
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'subscriptionEntitlements','lifetime'),{revoked:true}));
    await assertFails(getDoc(doc(signalDb,'users','lifetime','books','saved')));
    await assertFails(setDoc(doc(signalDb,'users','lifetime','books','revoked'),{title:'Blocked'}));
    await assertFails(deleteDoc(doc(signalDb,'users','lifetime','books','saved')));
    await assertSucceeds(getDoc(ownApproval)); // Recovery UX, not a cloud grant.
    await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'subscriptionEntitlements','lifetime'),{revoked:false}));
    console.log('PASS: own opaque revision readable; forged revision and cross-account/private marker reads denied; lifetime revocation blocks cloud data before notification');
    // An existing paid/approved grant is insufficient without a verified token.
    // Keep self-approval reads available for access/recovery UX; deny library data.
    for(const token of [
      {email_verified:false,email:'monthly@example.test'},
      {email:'monthly@example.test'},
      {email_verified:true},
    ]){
      const unverified=env.authenticatedContext('monthly',token).firestore();
      await assertSucceeds(getDoc(doc(unverified,'approvedUsers','monthly')));
      const record=doc(unverified,'users','monthly','books','new');
      await assertFails(getDoc(record));
      await assertFails(getDocs(collection(unverified,'users','monthly','books')));
      await assertFails(setDoc(doc(unverified,'users','monthly','books','denied'),{title:'Denied'}));
      await assertFails(updateDoc(record,{title:'Denied'}));
      await assertFails(deleteDoc(record));
    }
    console.log('PASS: paid approved member with unverified or incomplete token cannot read or write cloud library');
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      await setDoc(doc(db,'appConfig','registration'),{mode:'open'});
      await setDoc(doc(db,'invitations','new@example.test'),{email:'new@example.test',status:'pending',expiresAt:Date.now()+600000,createdBy:'owner'});
    });
    const newcomer=env.authenticatedContext('new',{email_verified:true,email:'new@example.test'}).firestore();
    const ownRoster=doc(newcomer,'betaTesterRoster','new@example.test');
    await assertFails(getDoc(ownRoster));
    await assertFails(getDocs(collection(newcomer,'betaTesterRoster')));
    await assertFails(setDoc(ownRoster,{email:'new@example.test',status:'approved',approvedBy:require('../functions-push/beta-owner').OWNER_UID}));
    await assertFails(getDoc(doc(newcomer,'users','monthly','books','new')));
    await assertFails(setDoc(doc(newcomer,'users','new','books','fake'),{title:'Denied'}));
    await assertFails(setDoc(doc(newcomer,'approvedUsers','new'),{enabled:true,email:'new@example.test',joinedAt:serverTimestamp()}));
    const batch=writeBatch(newcomer);
    batch.set(doc(newcomer,'approvedUsers','new'),{enabled:true,email:'new@example.test',joinedAt:serverTimestamp()});
    batch.update(doc(newcomer,'invitations','new@example.test'),{status:'accepted',acceptedUid:'new',acceptedAt:serverTimestamp()});
    await assertFails(batch.commit());
    console.log('PASS: even open mode or legacy invite cannot self-grant; owner-verified server claim required');

    const anonymous = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymous, 'users', 'monthly', 'books', 'new')));
    const ownerUid=require('../functions-push/beta-owner').OWNER_UID;
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      await setDoc(doc(db,'approvedUsers',ownerUid),{enabled:true});
      await setDoc(doc(db,'subscriptionEntitlements',ownerUid),grants.lifetime);
      await setDoc(doc(db,'appConfig','maintenance'),{enabled:true,message:'Maintenance test',revision:1});
    });
    const member=env.authenticatedContext('monthly',{email_verified:true,email:'monthly@example.test'}).firestore();
    const owner=env.authenticatedContext(ownerUid,{email_verified:true,email:'owner@example.test'}).firestore();
    await assertSucceeds(getDoc(doc(anonymous,'appConfig','maintenance')));
    await assertFails(setDoc(doc(member,'appConfig','maintenance'),{enabled:false}));
    await assertFails(setDoc(doc(owner,'appConfig','maintenance'),{enabled:false}));
    await assertFails(getDocs(collection(member,'users','monthly','books')));
    await assertFails(setDoc(doc(member,'users','monthly','books','during'),{title:'Blocked'}));
    await assertSucceeds(setDoc(doc(owner,'users',ownerUid,'books','during'),{title:'Owner test'}));
    await assertSucceeds(getDoc(doc(owner,'users',ownerUid,'books','during')));
    await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'appConfig','maintenance'),{enabled:false,message:'Maintenance test',revision:2}));
    await assertSucceeds(setDoc(doc(member,'users','monthly','books','after'),{title:'Restored'}));
    console.log('PASS: maintenance blocks standard members; verified owner exempt; only Admin SDK may change policy');
    console.log('PASS: active paid cloud access only; expiration, sandbox, revoked, suspended, cross-account and entitlement writes denied');
  } finally {
    await env.cleanup();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });


