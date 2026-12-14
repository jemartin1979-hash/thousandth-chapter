'use strict';
const {clearPriority}=require('../functions-push/retired-book-field');

// Run only after the compatibility handler is active. The completion flag
// avoids a new scan on the next release. No book contents go into the log.
async function migrate(db,documentId,deleteField){
 const marker=db.doc('appConfig/removedBookPriorityV1');
 if((await marker.get()).get('complete')===true)return {skipped:true};
 const pageSize=200;
 let cursor,removed=0;
 do{
  let query=db.collectionGroup('books').select('priority').orderBy(documentId).limit(pageSize);
  if(cursor)query=query.startAfter(cursor);
  const page=await query.get();
  for(let i=0;i<page.docs.length;i+=10){
   const written=await Promise.all(page.docs.slice(i,i+10).map(doc=>clearPriority(doc,deleteField)));
   removed+=written.filter(Boolean).length;
  }
  cursor=page.docs.length===pageSize?page.docs.at(-1):null;
 }while(cursor);
 await marker.set({complete:true});
 return {removed};
}
module.exports={migrate};

if(require.main===module){
 const {initializeApp,deleteApp}=require('firebase-admin/app');
 const {getFirestore,FieldPath,FieldValue}=require('firebase-admin/firestore');
 const projectId='thousandth-chapter-dev';
 if(process.argv[2]!==projectId)throw Error('Expected the TTC beta project.');
 const app=initializeApp({projectId});
 migrate(getFirestore(app),FieldPath.documentId(),()=>FieldValue.delete())
  .then(result=>console.log('Retired book field cleanup',result))
  .catch(error=>{console.error('Book field cleanup incomplete',error.code||'unknown');process.exitCode=1})
  .finally(()=>deleteApp(app));
}
