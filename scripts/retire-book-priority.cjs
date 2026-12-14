'use strict';
// The deployment identity is read-only. Check just the completion flag.
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const projectId='thousandth-chapter-dev';
if(process.argv[2]!==projectId)throw Error('Expected the TTC beta project.');
const app=initializeApp({projectId});
getFirestore(app).doc('appConfig/removedBookConditionV1').get().then(snapshot=>{
 if(snapshot.get('complete')!==true)throw Error('No completion flag');
 console.log('Verified one-time book Condition cleanup.');
}).catch(error=>{
 console.error('Book field cleanup incomplete',error.code||'unknown');
 process.exitCode=1;
}).finally(()=>deleteApp(app));
