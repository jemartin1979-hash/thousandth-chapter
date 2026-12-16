const fs = require('node:fs');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocs, deleteDoc, setDoc, updateDoc } = require('firebase/firestore');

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
      await assertFails(getDoc(doc(database, 'users', uid==='monthly'?'annual':'monthly', 'books', 'new')));
    }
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
