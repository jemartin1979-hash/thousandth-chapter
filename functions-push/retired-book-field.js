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

module.exports={clearPriority,priorityOnlyChange};
