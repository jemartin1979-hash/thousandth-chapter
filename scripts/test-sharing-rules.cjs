const fs=require('fs'),{initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,setDoc,getDoc,getDocs,updateDoc}=require('firebase/firestore');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-ttc-sharing',firestore:{rules:fs.readFileSync('firestore.v1.10.0.rules','utf8')}});
 try{
  await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const uid of ['owner','other'])await setDoc(doc(db,'approvedUsers',uid),{enabled:true});await setDoc(doc(db,'users','owner','books','private'),{notes:'private'});});
  const db=env.authenticatedContext('owner',{email_verified:true,email:'owner@example.com'}).firestore();
  const other=env.authenticatedContext('other').firestore(),unapproved=env.authenticatedContext('unapproved').firestore(),anon=env.unauthenticatedContext().firestore();
  const token='a'.repeat(48),p='sharedLibrariesV2/'+token,initial={owner:'owner',enabled:false,generation:'',collections:['tbr'],guestUid:'',expires:0};
  const book=p+'/generations/g1/books/b',oldBook=p+'/generations/g0/books/b';
  await assertSucceeds(getDoc(doc(db,p)));await assertFails(getDoc(doc(anon,p)));await assertFails(getDoc(doc(unapproved,p)));
  await assertFails(setDoc(doc(other,p),initial));await assertSucceeds(setDoc(doc(db,p),initial));await assertFails(getDoc(doc(anon,p)));
  await assertFails(setDoc(doc(db,book),{title:'Bad',notes:'private'}));await assertFails(setDoc(doc(other,book),{title:'Bad'}));
  await assertSucceeds(setDoc(doc(db,book),{title:'Book',tbr:true}));await assertSucceeds(setDoc(doc(db,oldBook),{title:'Old',tbr:true}));
  const meta={...initial,enabled:true,generation:'g1',name:'Library',theme:'Classic',goal:0,physicalCount:0,readingCount:0,readingGoal:0};
  await assertSucceeds(setDoc(doc(db,p),meta));
  await assertSucceeds(getDoc(doc(anon,p)));await assertSucceeds(getDocs(collection(anon,p+'/generations/g1/books')));
  await assertFails(getDoc(doc(anon,oldBook)));await assertFails(getDoc(doc(db,"libraryConnectionsV1","test")));await assertFails(setDoc(doc(db,"libraryConnectionsV1","test"),{ownerUid:"owner"}));await assertFails(getDoc(doc(db,"libraryConnectionLimits","test")));await assertFails(getDocs(collection(anon,'sharedLibrariesV2')));
  await assertFails(getDoc(doc(anon,'users','owner','books','private')));await assertFails(getDoc(doc(other,'users','owner','books','private')));
  await assertFails(updateDoc(doc(other,p),{enabled:false}));
  await assertSucceeds(updateDoc(doc(db,p),{guestUid:'other'}));await assertFails(getDoc(doc(anon,book)));await assertSucceeds(getDoc(doc(other,book)));
  await assertSucceeds(updateDoc(doc(db,p),{guestUid:'',expires:1}));await assertFails(getDoc(doc(anon,book)));
  await assertSucceeds(updateDoc(doc(db,p),{expires:0,enabled:false}));await assertFails(getDoc(doc(anon,book)));
  await assertSucceeds(updateDoc(doc(db,p),{enabled:true}));await env.withSecurityRulesDisabled(async c=>{await updateDoc(doc(c.firestore(),'approvedUsers','owner'),{enabled:false})});
  await assertFails(getDoc(doc(anon,book)));await assertFails(updateDoc(doc(db,p),{enabled:false}));
  console.log('PASS: owner/guest separation, missing-token check, private-field denial, revoked/expired/restricted/suspended access, stale generations');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
