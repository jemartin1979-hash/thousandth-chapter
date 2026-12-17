'use strict';
const {OWNER_UID, OWNERS_EMAIL, testerByEmail}=require('./beta-owner');
const {createHash}=require('node:crypto');
const {indexSavedBook}=require('./private-book-matching');
const hash=s=>createHash('sha256').update(s).digest('hex');
async function bookCount(db,uid){
 try{
  const snap=await db.collection('users/'+uid+'/books').count().get();
  const n=snap.data().count;
  return Number.isSafeInteger(n)&&n>=0?n:null;
 }catch{return null}
}
// Called only after requireOwner. A durable lock on the disabled grant prevents
// concurrent restore. Retain the lock until Auth and all private data are gone.
async function removeRevoked({db,auth,fail},request,email){
 const {uid,confirmEmail,bookCount:expected}=request.data;
 const reject=msg=>fail('failed-precondition',msg);
 const age=Date.now()/1000-request.auth.token.auth_time;
 if(!Number.isFinite(age)||age< -60||age>300||request.auth.token.firebase?.sign_in_provider==='custom')
  fail('permission-denied','Verify your owner sign-in again.');
 if(typeof uid!=='string'||!uid||uid.length>128||uid.includes('/')||uid===OWNER_UID||OWNERS_EMAIL(email)||email!==confirmEmail)
  fail('invalid-argument','Check the revoked account and typed email.');
 const grant=db.doc('approvedUsers/'+uid),inv=db.doc('invitations/'+email),roster=db.doc('betaTesterRoster/'+email);
 const entitlement=db.doc('subscriptionEntitlements/'+uid);
 const purchases=db.collection('billingPurchases').where('uid','==',uid);
 const live=await testerByEmail(auth,email);
 if(live&&live.uid!==uid)reject('The email belongs to a different account.');
 const linked=await auth.getUser(uid).catch(e=>{if(e.code!=='auth/user-not-found')throw e;return null});
 if(linked&&(!live||linked.email?.toLowerCase()!==email))reject('Account identity changed.');
 const n=await bookCount(db,uid);
 if(n===null||n!==expected)reject('Refresh the book count before deletion.');
 const check=(access,invite,entry)=>{
  if(!access||access.enabled!==false||access.betaRevokedBy!==OWNER_UID||
   (access.email||'').toLowerCase()!==email||(!linked&&!access.deleting)||
   (invite?.acceptedUid&&invite.acceptedUid!==uid)||(entry?.claimedUid&&entry.claimedUid!==uid))
   reject('The account must still be revoked and match the selected email.');
 };
 await db.runTransaction(async tx=>{
  const [a,b,c,e,receipts]=await Promise.all([grant,inv,roster,entitlement,purchases].map(ref=>tx.get(ref)));
  check(a.data(),b.data(),c.data());
  if((e.exists&&(e.data().store!=='ttc-beta'||e.data().recurringStore))||
     receipts.docs.some(d=>d.data().store!=='ttc-beta'||d.id!==hash('production:ttc-beta:'+uid)))
   reject('Review store purchases first. Account removal cannot cancel a store subscription.');
  tx.update(grant,{deleting:true,email});
  for(const doc of receipts.docs)tx.delete(doc.ref);
  tx.delete(entitlement);
 });
 if(linked){
  await auth.updateUser(uid,{disabled:true});
  await auth.revokeRefreshTokens(uid);
 }
 // TTC stores book photos and documents within the reader's private subtree.
 const root=db.doc('users/'+uid);
 await db.recursiveDelete(root);
 if((await root.get()).exists||(await root.listCollections()).length)reject('Private library cleanup incomplete. Retry deletion.');
 // Remove per-book anonymous matching memberships after the library is gone.
 // Queries are private and idempotent; stale buckets are also live-validated
 // on every lookup. This is part of explicit revoked-account deletion only.
 const matchState=db.collection('ttcMatchBookStateV1').where('uid','==',uid).limit(100);
 for(let i=0;i<20;i++){
  const page=await matchState.get();if(page.empty)break;
  for(const item of page.docs)await indexSavedBook(db,uid,item.data().bookId);
 }
 if(!(await matchState.get()).empty)reject('Matching data cleanup incomplete. Retry deletion.');

 for(const [collection,field,value] of [
  ['libraryConnectionsV1','ownerUid',uid],['libraryConnectionsV1','guestUid',uid],
  ['libraryConnectionsV1','recipientUid',uid],['libraryConnectionsV1','recipientHash',hash(email)],
  ['pushDevicesV1','uid',uid],['adminEmailIssues','email',email],['ownerPlanHistory','uid',uid],['ttcMatchLookupLimitsV1','uid',uid]
 ]){
  const query=db.collection(collection).where(field,'==',value).limit(100);
  for(let i=0;i<20;i++){
   const page=await query.get();if(page.empty)break;
   const batch=db.batch();
   for(const doc of page.docs)batch.delete(doc.ref,{lastUpdateTime:doc.updateTime});
   await batch.commit()
  }
  if(!(await query.get()).empty)reject('Cleanup incomplete. Retry deletion.')
 }
 if(linked)await auth.deleteUser(uid);
 if(await testerByEmail(auth,email))reject('Email is still registered.');
 const refs=[grant,inv,roster,db.doc('accessRequests/'+uid),db.doc('freeScanUsage/'+uid),db.doc('nativeAccountSessionLimits/'+uid)];
 await db.runTransaction(async tx=>{
  const [a,b,c]=await Promise.all([grant,inv,roster].map(ref=>tx.get(ref)));
  check(a.data(),b.data(),c.data());
  if(!a.data().deleting)reject('Deletion interrupted.');
  for(const ref of refs)tx.delete(ref)
 });
 if((await db.getAll(...refs,entitlement)).some(d=>d.exists)||await testerByEmail(auth,email))
  reject('Could not confirm cleanup. Refresh App Access.');
 return {removed:true}
}
module.exports={bookCount,removeRevoked};
