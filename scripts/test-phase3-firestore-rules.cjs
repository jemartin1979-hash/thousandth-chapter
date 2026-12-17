'use strict';
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc}=require('firebase/firestore');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-ttc-subscriptions',firestore:{rules:fs.readFileSync('firestore.phase3-candidate.rules','utf8')}});
 try{
  const entitlement={store:'ttc-beta',source:'billing',environment:'production',plan:'lifetime',revoked:false};
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   for(const uid of ['active','deleting','sandbox','revoked','suspended']){
    await setDoc(doc(db,'approvedUsers',uid),{enabled:uid!=='suspended',...(uid==='deleting'?{deleting:true}:{})});
    await setDoc(doc(db,'subscriptionEntitlements',uid),uid==='sandbox'?{...entitlement,store:'app-store',environment:'sandbox'}:uid==='revoked'?{...entitlement,revoked:true}:entitlement);
    await setDoc(doc(db,'users',uid),{name:'Fixture'});
    await setDoc(doc(db,'users',uid,'books','book'),{title:'Fixture book'});
    await setDoc(doc(db,'users',uid,'bookChangesV1','head'),{generation:1});
   }
  });
  for(const uid of ['active','deleting','sandbox','revoked','suspended']){
   const db=env.authenticatedContext(uid,{email_verified:true,email:uid+'@example.test'}).firestore();
   const access=uid==='active'?assertSucceeds:assertFails;
   const own=doc(db,'users',uid,'books','book');
   await access(getDoc(doc(db,'users',uid)));
   await access(getDoc(own));
   await access(getDocs(collection(db,'users',uid,'books')));
   await access(updateDoc(own,{title:'Edited fixture'}));
   await access(setDoc(doc(db,'users',uid,'books','new'),{title:'New fixture'}));
   await access(deleteDoc(own));
   await assertSucceeds(getDoc(doc(db,'approvedUsers',uid)));
   await assertFails(updateDoc(doc(db,'approvedUsers',uid),{deleting:false}));
   await assertFails(setDoc(doc(db,'users',uid,'bookChangesV1','head'),{generation:2}));
   await assertFails(setDoc(doc(db,'subscriptionEntitlements',uid),entitlement));
   const other=doc(db,'users',uid==='active'?'deleting':'active','books','other');
   await assertFails(getDoc(other));await assertFails(setDoc(other,{title:'Unauthorized'}));await assertFails(deleteDoc(other));
   await assertFails(getDoc(doc(db,'libraryConnectionsV1','other')));
   await assertFails(setDoc(doc(db,'libraryConnectionsV1','other'),{ownerUid:uid}));
  }
  // Ownership/share flags must be booleans if newly written. Do not force
  // existing malformed legacy records to migrate merely to save another field.
  const db=env.authenticatedContext('active',{email_verified:true,email:'active@example.test'}).firestore();
  for(const key of ['owned','borrowed','tbr','wishlist','lendable']){
   const fresh=doc(db,'users','active','books','new-'+key);
   for(const bad of ['true',1,null,{enabled:true}])await assertFails(setDoc(fresh,{title:'New',[key]:bad}));
   await assertSucceeds(setDoc(fresh,{title:'New',[key]:true}));
   await assertFails(updateDoc(fresh,{[key]:'false'}));
   await assertSucceeds(updateDoc(fresh,{[key]:false}));
  }
  await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'users','active','books','legacy'),{title:'Legacy',owned:'true',tbr:null}));
  const legacy=doc(db,'users','active','books','legacy');
  await assertSucceeds(getDoc(legacy));
  await assertSucceeds(updateDoc(legacy,{title:'Unrelated edit'}));
  await assertFails(updateDoc(legacy,{owned:'false'}));
  await assertSucceeds(updateDoc(legacy,{owned:true,tbr:false}));
  await assertSucceeds(deleteDoc(legacy));
  console.log('PASS: new or changed ownership/share/lending flags require Boolean values; unrelated edits to legacy records and repair/delete are preserved');
  console.log('PASS: active production member can use library; deletion-pending, sandbox, revoked, suspended, cross-account and forged server-owned records denied');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exitCode=1});
