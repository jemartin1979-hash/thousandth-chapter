'use strict';
// Inventory only. A matching invitation is a hint for review, never a grant.
// Use the existing dev read identity and never fetch any book contents.
const {OWNER_UID} = require('../functions-push/beta-owner');
async function inventory(db){
  const totals = {approved:0,withBooks:0,withAccessRecord:0,withBooksNoRecord:0,
    ownerWithBooksNoRecord:0,rosterWithBooksNoRecord:0,otherWithBooksNoRecord:0};
  const list = await db.collection('approvedUsers').where('enabled','==',true).select('email').limit(201).get();
  if(!list.size || list.size>200) throw Error('Unexpected beta size');
  for (const account of list.docs) {
    totals.approved++;
    const uid = account.id;
    const record = await db.doc('subscriptionEntitlements/'+uid).get();
    if(record.exists) totals.withAccessRecord++;
    const books = await db.collection('users/'+uid+'/books').select().limit(1).get();
    if(books.empty) continue;
    totals.withBooks++;
    if(record.exists) continue;
    totals.withBooksNoRecord++;
    if(uid===OWNER_UID){totals.ownerWithBooksNoRecord++;continue}
    const email = account.data().email?.trim().toLowerCase();
    if(email && !email.includes('/')){
      const roster=(await db.doc('betaTesterRoster/'+email).get()).data();
      const legacy=roster?null:(await db.doc('invitations/'+email).get()).data();
      if (roster ? roster.email===email && roster.approvedBy===OWNER_UID && roster.claimedUid===uid && roster.status==='claimed'
        : legacy?.email===email && legacy.createdBy===OWNER_UID && legacy.acceptedUid===uid && legacy.status==='accepted'){
        totals.rosterWithBooksNoRecord++;
        continue;
      }
    }
    totals.otherWithBooksNoRecord++;
  }
  return totals;
}
async function main(){
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const app=initializeApp({projectId:'thousandth-chapter-dev'});
  try{console.log('Beta coverage counts',JSON.stringify(await inventory(getFirestore(app))))}
  finally{await deleteApp(app)}
}
if(require.main===module) main().catch(e=>{
  console.error('Read-only beta count unavailable',Number.isInteger(e.code)?e.code:'unknown');
  process.exitCode=1;
});
module.exports={inventory};
