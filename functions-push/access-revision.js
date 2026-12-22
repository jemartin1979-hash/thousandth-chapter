'use strict';
const {createHash}=require('node:crypto');
// No identity, plan, billing, or book details are copied. The existing
// owner-readable approval document holds only an opaque invalidation revision.
// Reordered/retried events may cause a redundant check, never a grant of access.
const keys=['membershipType','plan','revoked','store','environment','source','paidThroughMs','ownerAssigned','freeSinceMs','inGracePeriod'];
function relevant(before,after){
 if(!before||!after)return before!==after;
 return keys.some(k=>before[k]!==after[k]);
}
async function invalidateEntitlement(db,event){
 const uid=event.params?.uid;
 if(typeof uid!=='string'||!/^[A-Za-z0-9_-]+$/.test(uid)||typeof event.id!=='string'||!event.id||
 !relevant(event.data?.before.data(),event.data?.after.data()))return false;
 const revision=createHash('sha256').update(event.id).digest('hex');
 const ref=db.doc('approvedUsers/'+uid);
 return db.runTransaction(async tx=>{
  const snap=await tx.get(ref),row=snap.data();
  // Never create an approval or revive a deleted/suspended account.
  if(!snap.exists||row?.enabled!==true||row.deleting===true||row.accessRevisionV1===revision)return false;
  tx.update(ref,{accessRevisionV1:revision});return true;
 });
}
module.exports={invalidateEntitlement,relevant};
