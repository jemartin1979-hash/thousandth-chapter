'use strict';
const {isDeepStrictEqual}=require('node:util');
const hasPriority=data=>data!=null&&Object.hasOwn(data,'priority');

// Older installed clients can still send the former field with a real edit.
// Never recreate a deleted book or write a stale copy of another field.
async function clearPriority(snapshot,deleteField){
 if(!/^users\/[^/]+\/books\/[^/]+$/.test(snapshot.ref.path))return false;
 if(!hasPriority(snapshot.data()))return false;
 try{
  await snapshot.ref.update({priority:deleteField()});
  return true;
 }catch(error){
  if(error.code===5||error.code==='not-found')return false;
  throw error;
 }
}

// Do not fan out a maintenance-only change to other devices or send alerts.
// A create, delete or concurrent change to any other field still runs every job.
async function priorityOnlyChange(event,deleteField){
 const after=event.data?.after,before=event.data?.before;
 if(!after?.exists||!before)return false;
 const data=after.data();
 const prior=before.exists?before.data():null;
 if(!hasPriority(data)&&!hasPriority(prior))return false;
 if(hasPriority(data))await clearPriority(after,deleteField);
 if(!prior)return false;
 const {priority:old,...previous}=prior,{priority:ignored,...current}=data;
 return isDeepStrictEqual(previous,current);
}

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
module.exports={clearPriority,priorityOnlyChange,migrate};
