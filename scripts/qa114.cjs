'use strict';
const assert=require('node:assert/strict');
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(127\.0\.0\.1|localhost):\d+$/);
const projectId='demo-ttc-subscriptions';
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {initializeTestEnvironment,assertFails}=require('@firebase/rules-unit-testing');
const {doc,getDocFromServer,setDoc}=require('firebase/firestore');
const {providerAdmin}=require('../functions-push/provider-admin');
const {copyrightReview}=require('../functions-push/copyright-review');
const {reader}=require('../functions/provider-policy');
const app=initializeApp({projectId}),db=getFirestore(app);
const dep={db,fail:c=>{throw Error(c)},timestamp:()=>FieldValue.serverTimestamp(),deleteField:()=>FieldValue.delete()};
const policy=(action,x={})=>providerAdmin(dep,'owner-fixture',action,x);
const account='reader114',isbn='9780306406157',key='users/'+account+'/books/test114';
const request=data=>copyrightReview(dep,{auth:{uid:'owner-fixture',token:{auth_time:Math.floor(Date.now()/1000)}},data:{uid:account,caseId:'TEST-114',...data}});
(async()=>{
 const env=await initializeTestEnvironment({projectId,firestore:{rules:require('fs').readFileSync('firestore.subscriptions.rules','utf8')}});
 try{
  await env.clearFirestore();
  const first=await policy('getBookProviders');
  const keys=['google','open','openArt','googleArt','publisherArt'];
  assert(keys.every(k=>first.flags[k]===false));
  const restored=await policy('setBookProviders',{revision:0,flags:{...first.flags,...Object.fromEntries(keys.map(k=>[k,true]))}});
  assert(keys.every(k=>restored.flags[k]));
  await policy('setBookProviders',{revision:1,flags:first.flags});
  const projection=await reader(db)();
  assert(keys.every(k=>!projection.flags[k]));assert.equal((await policy('providerHistory')).history.length,2);
  const route=require('../functions/provider-routing');
  const malicious=route.initial();malicious.rules.datacite.commercial=true;malicious.rules.datacite.daily=5000;
  assert.equal(projection.flags.datacite,false);
  await assert.rejects(policy('setBookProviders',{revision:2,flags:first.flags,routing:malicious}),/failed-precondition/);
  // Isolated fixture emulates a previously persisted enabled rule. Projection
  // must be fail-closed without changing saved metadata or other settings.
  await db.doc('appConfig/bookProvidersV1').update({routing:malicious});
  const staleProjection=await reader(db)();
  assert.equal(staleProjection.flags.datacite,false);
  assert.equal((await policy('getBookProviders')).routing.rules.datacite.daily,0);
  assert.equal((await db.doc('appConfig/bookProvidersV1').get()).data().routing.rules.datacite.daily,5000);

  const met=route.accounting(db,Date.now);
  const reservations=await Promise.all([met.reserve('isbnio',2,1),met.reserve('isbnio',2,1)]);
  assert.equal(reservations.filter(Boolean).length,1);
  await met.finish('isbnio',reservations.find(Boolean),'hit');
  const meterReport=await policy('getBookProviders',{usage:true});
  assert.equal(meterReport.usage.isbnio.hits,1);
  await assert.rejects(policy('setBookProviders',{revision:2,flags:first.flags,routing:{...route.initial(),budget:-1}}));
  const order=route.initial();order.order.reverse();
  const update=await policy('setBookProviders',{revision:2,flags:first.flags,routing:order});
  assert.deepEqual(update.routing.order,order.order);
  await assert.rejects(policy('setBookProviders',{revision:2,flags:first.flags,routing:order}));
  order.rules.crossref.retain=true;
  const retained=await policy('setBookProviders',{revision:update.revision,flags:first.flags,routing:order});
  const storeRead=reader(db);
  let remoteCalls=0;
  const query=require('../functions/open-editions').create({db,normalize:x=>x,fetcher:async()=>(remoteCalls++,new Response(JSON.stringify({message:{items:[{type:'book',title:['Example'],author:[{family:'Fixture'}],ISBN:[isbn]}]}})))});
  assert.equal((await query(isbn,storeRead,true)).books[0].title,'Example');
  const facts=(await db.doc('ttcLookupFactsV1/crossref-'+isbn).get()).data();
  assert.deepEqual(Object.keys(facts).sort(),['author','isbn','savedAt','source','title','version']);
  // The reader intentionally still has a warm policy cache. A revoked route
  // must not return the warmed exact cached result after the policy changes.
  const disabledRoute=structuredClone(order);disabledRoute.rules.crossref.commercial=false;
  await policy('setBookProviders',{revision:retained.revision,flags:first.flags,routing:disabledRoute});
  assert.deepEqual(await query(isbn,storeRead,true),{books:[],incomplete:true});
  assert.equal(remoteCalls,1);

  const book=db.doc(key);
  await book.set({title:'Private fixture',cover:'https://covers.openlibrary.org/b/id/123-L.jpg',isbn,notes:'do not expose',signaturePhoto:'private-fixture'});
  const impact=await policy('providerImpact');
  assert.equal(impact.users,1);assert.equal(impact.library.open,1);
  const preview=()=>request({action:'reviewLibraryFields',isbn});
  const report=await preview();
  assert.equal(report.matches.length,1);
  assert(!JSON.stringify([impact,report]).includes('private-fixture'));
  const remove=r=>request({action:'removeLibraryField',bookId:'test114',field:'cover',expected:r.matches[0].revision,confirm:'REMOVE TEST-114'});
  await book.update({notes:'updated'});
  await assert.rejects(remove(report),/aborted/);
  const fresh=await preview();await remove(fresh);await assert.rejects(remove(fresh),/aborted/);
  assert.deepEqual((await book.get()).data(),{title:'Private fixture',isbn,notes:'updated',signaturePhoto:'private-fixture'});
  const audit=await db.collection('ttcCopyrightEventsV1').get();assert.equal(audit.size,3);
  for(const auth of [env.unauthenticatedContext(),env.authenticatedContext('reader114',{email_verified:true,email:'reader@example.com'})]){
   const client=auth.firestore();
   for(const name of ['appConfig/bookProvidersV1','appConfig/bookProvidersV1/usage/isbnio','ttcLookupFactsV1/crossref-'+isbn,'appConfig/bookProvidersV1/history/2',audit.docs[0].ref.path]){
    const r=doc(client,name);await assertFails(getDocFromServer(r));await assertFails(setDoc(r,{enabled:true}));
   }
  }
  const beforeCover=await policy('getBookProviders'),keyDisplay='openLibraryCoverDisplay';
  assert.equal(beforeCover[keyDisplay],false);
  const beforeProjection=(await reader(db)()).flags;
  const direct=await policy('setBookProviders',{revision:beforeCover.revision,flags:beforeCover.flags,[keyDisplay]:true});
  assert.deepEqual((await reader(db)()).flags,{...beforeProjection,[keyDisplay]:true});
  assert(keys.every(k=>!direct.flags[k]));
  assert.equal(direct.routing.rules.datacite.commercial,false);
  const toggled=await policy('setBookProviders',{revision:direct.revision,flags:{...direct.flags,covers:false}});
  assert.equal(toggled[keyDisplay],true);assert.equal((await reader(db)()).flags[keyDisplay],false);
  const revoked=await policy('setBookProviders',{revision:toggled.revision,flags:beforeCover.flags,[keyDisplay]:false});
  assert.deepEqual((await reader(db)()).flags,beforeProjection);
  const directHistory=await db.doc('appConfig/bookProvidersV1/history/'+revoked.revision).get();
  assert.equal(directHistory.data().beforeOpenLibraryCoverDisplay,true);
  assert.equal(directHistory.data().openLibraryCoverDisplay,false);
  assert.deepEqual((await book.get()).data(),{title:'Private fixture',isbn,notes:'updated',signaturePhoto:'private-fixture'});
  console.log('PASS isolated Open Library direct-display opt-in, legacy preservation, master hold, revocation and unchanged book');
  console.log('PASS reversible provider hold, aggregate privacy, single-field isolated removal, concurrent edit, audit, anonymous and user access denial');
 }finally{await env.cleanup();await deleteApp(app)}
})().catch(e=>{console.error(e);process.exitCode=1});
