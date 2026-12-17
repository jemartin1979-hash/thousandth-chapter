'use strict';
const { randomUUID } = require('node:crypto');

// Capture every write, even when push and email are disabled. A marker is
// only an invalidation. The client reads the current book (or its absence)
// rather than replaying an event whose delivery may have been delayed.
function bookChangeRecorder({db, serverTimestamp}) {
 let ready;
 async function publishReady(){
  try{
   // Only a working trigger can activate the protocol. Do not overwrite
   // a disabled switch or a new generation selected by an administrator.
   await db().doc('appConfig/bookChangesV1').create({enabled:true,epoch:randomUUID()});
  }catch(error){
   if(error.code!==6&&error.code!=='already-exists')throw error;
  }
 }
 return async event=>{
  const {uid,bookId}=event.params;
  const marker=db().collection('users').doc(uid).collection('bookChangesV1').doc(bookId);
  // Leave the marker in place on deletion. The time is the marker write
  // time, never the device clock or the original event delivery time.
  // Preserve the latest processed successful addition/edit, not a deletion.
  // Uses the existing marker write rather than a new per-book document.
  await marker.set({changedAt:serverTimestamp(),token:event.id,...(event.data?.after?.exists?{lastSavedAt:serverTimestamp()}:null)},{merge:true});
  if(!ready)ready=publishReady().catch(error=>{ready=null;throw error});
  await ready;
 };
}
module.exports={bookChangeRecorder};
