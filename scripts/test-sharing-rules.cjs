const fs=require('fs'),{initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,setDoc,getDoc,getDocs,updateDoc}=require('firebase/firestore');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-ttc-sharing',firestore:{rules:fs.readFileSync('firestore.v1.10.1.rules','utf8')}});
 try{
  const path='sharedLibrariesV2/'+'a'.repeat(48),book=path+'/generations/g1/books/b';
  await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();for(const uid of ['owner','other'])await setDoc(doc(db,'approvedUsers',uid),{enabled:true});await setDoc(doc(db,'users','owner','books','private'),{notes:'private'});await setDoc(doc(db,path),{owner:'owner',enabled:true,guestUid:'',generation:'g1'});await setDoc(doc(db,book),{title:'Formerly public book'});await setDoc(doc(db,'libraryConnectionsV1','test'),{ownerUid:'owner'});});
  const owner=env.authenticatedContext('owner',{email_verified:true,email:'owner@example.com'}).firestore(),other=env.authenticatedContext('other',{email_verified:true,email:'other@example.com'}).firestore(),unapproved=env.authenticatedContext('unapproved').firestore(),anon=env.unauthenticatedContext().firestore();
  for(const db of [owner,other,unapproved,anon]){
   await assertFails(getDoc(doc(db,path)));await assertFails(getDoc(doc(db,book)));await assertFails(getDocs(collection(db,path+'/generations/g1/books')));await assertFails(setDoc(doc(db,path),{owner:'owner',enabled:true}));await assertFails(updateDoc(doc(db,path),{enabled:true}));await assertFails(getDoc(doc(db,'libraryConnectionsV1','test')));await assertFails(setDoc(doc(db,'libraryConnectionsV1','test'),{ownerUid:'owner'}));await assertFails(getDoc(doc(db,'libraryConnectionMailLimits','test')));
  }
  await assertSucceeds(getDoc(doc(owner,'users','owner','books','private')));await assertFails(getDoc(doc(other,'users','owner','books','private')));await assertFails(getDoc(doc(anon,'users','owner','books','private')));await assertSucceeds(getDoc(doc(owner,'approvedUsers','owner')));
  console.log('PASS: all old links and generations blocked for all users; own records and approvals preserved; connections and email limits server-only');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
