'use strict';
const {isDeepStrictEqual}=require('node:util');
const retired=['priority','condition'];
const hasRetiredField=data=>data!=null&&retired.some(key=>Object.hasOwn(data,key));

// Older installed clients may still send retired fields with a real edit.
// Delete only top-level book fields. Seller quotes and notes stay intact.
async function clearRetiredFields(snapshot,deleteField){
 if(!/^users\/[^/]+\/books\/[^/]+$/.test(snapshot.ref.path))return false;
 const data=snapshot.data();
 if(!hasRetiredField(data))return false;
 const patch={};
 for(const key of retired)if(Object.hasOwn(data,key))patch[key]=deleteField();
 try{
  await snapshot.ref.update(patch);
  return true;
 }catch(error){
  if(error.code===5||error.code==='not-found')return false;
  throw error;
 }
}

// Suppress notifications and change-feed writes for maintenance alone.
// A real edit accompanying a cleanup must still reach the other devices.
async function retiredFieldsOnlyChange(event,deleteField){
 const after=event.data?.after,before=event.data?.before;
 if(!after?.exists||!before)return false;
 const data=after.data(),prior=before.exists?before.data():null;
 if(!hasRetiredField(data)&&!hasRetiredField(prior))return false;
 if(hasRetiredField(data))await clearRetiredFields(after,deleteField);
 if(!prior)return false;
 const previous={...prior},current={...data};
 for(const key of retired){delete previous[key];delete current[key]}
 return isDeepStrictEqual(previous,current);
}

// The earlier priority cleanup can already be complete. Use a new marker
// for Condition and project only the two retired fields in one pass.
async function migrate(db,documentId,deleteField){
 const marker=db.doc('appConfig/removedBookConditionV1');
 if((await marker.get()).get('complete')===true)return {skipped:true};
 const pageSize=200;
 let cursor,removed=0;
 do{
  let query=db.collectionGroup('books').select(...retired).orderBy(documentId).limit(pageSize);
  if(cursor)query=query.startAfter(cursor);
  const page=await query.get();
  for(let i=0;i<page.docs.length;i+=10){
   const written=await Promise.all(page.docs.slice(i,i+10).map(doc=>clearRetiredFields(doc,deleteField)));
   removed+=written.filter(Boolean).length;
  }
  cursor=page.docs.length===pageSize?page.docs.at(-1):null;
 }while(cursor);
 await marker.set({complete:true});
 return {removed};
}
module.exports={clearRetiredFields,retiredFieldsOnlyChange,migrate};
