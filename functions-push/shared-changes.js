'use strict';
const {createHash,randomUUID}=require('node:crypto');
// Every permissions edit, pause, new invitation or restored grant changes
// the namespace. Neither the change index nor its raw IDs are client readable.
function grantFor(snap){
 const t=snap.updateTime;
 return createHash('sha256').update([snap.id,t.seconds,t.nanoseconds].join(':')).digest('hex');
}
async function sharedHead(db,snap){
 const grant=grantFor(snap);
 const result=await db.collection('sharedChangesV1/'+grant+'/books').orderBy('at','desc').limit(1).get();
 const first=result.docs[0],t=first?.data().at;
 return {grant,head:first?.data().nonce||'empty',at:t?t.seconds*1000000+Math.floor(t.nanoseconds/1000):0};
}
// Only an actual guest-visible change should invalidate the shared payload.
// Private position, notes, acquired price, receipts and timestamp-only saves
// must not fan out one marker and sync hint per recipient.
const publicFields=["title","subtitle","author","isbn","publisher","published","pages","narrator","durationMinutes","genre","series","boxedSet","volume","language","edition","format","description","owned","tbr","wishlist","borrowed","lendable","signed","firstEdition","arc","cover","added","coverZoom","coverX","coverY","rating"];
const publicFinished=b=>(Array.isArray(b?.readings)?b.readings:[]).map(x=>typeof x?.finished==="string"?x.finished.slice(0,10):"").filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort().at(-1)||"";
function guestVisibleChange(before,after){
 if(!before||!after)return before!==after;
 return publicFields.some(k=>{const a=before[k]??null,b=after[k]??null;return a!==b&&(typeof a!=="object"&&typeof b!=="object"||JSON.stringify(a)!==JSON.stringify(b))})||
  (before.status==="Reading")!==(after.status==="Reading")||publicFinished(before)!==publicFinished(after);
}
function sharedEvents({db,serverTimestamp}){
 // A hint is an untrusted wake-up only. It contains no library data and
 // never renews a grant. Repeat or out-of-order triggers re-read current state.
 const hint=(batch,uid,kind)=>batch.set(db().doc('users/'+uid+'/syncHints/sharedV1'),{kind,nonce:randomUUID()});
 async function connection(event){
  const guests=new Set([event.data?.before?.data(),event.data?.after?.data()].map(r=>r?.guestUid).filter(Boolean));
  if(!guests.size)return;
  const batch=db().batch();
  for(const uid of guests)hint(batch,uid,'access');
  await batch.commit();
 }
 async function mark(owner,bookId,relevant,readOwnerLinks){
  if(!owner||!bookId)return;
  const store=db(),batch=store.batch(),guests=new Set();
  const links=readOwnerLinks?await readOwnerLinks():await store.collection('libraryConnectionsV1').where('ownerUid','==',owner).limit(51).get();
  for(const snap of links.docs.slice(0,51)){
   const link=snap.data();
   if(link.status!=='accepted'||!link.guestUid||!relevant(link))continue;
   const index=store.collection('sharedChangesV1/'+grantFor(snap)+'/books');
   batch.set(index.doc(bookId),{at:serverTimestamp(),nonce:randomUUID()});
   guests.add(link.guestUid);
  }
  for(const uid of guests)hint(batch,uid,'books');
  if(guests.size)await batch.commit();
 }
 function book(event,readOwnerLinks){
  const before=event.data?.before?.data(),after=event.data?.after?.data();
  if(!guestVisibleChange(before,after))return;
  function visible(b,k){
   if(!b)return false;
   if(k==='recent')return !!b.added;
   if(k==='readingStatus')return b.status==='Reading';
   if(k==='readHistory')return Array.isArray(b.readings)&&b.readings.some(x=>x?.finished);
   return ['owned','tbr','wishlist'].includes(k)&&b[k]===true;
  }
  if(!['recent','readingStatus','readHistory','owned','tbr','wishlist'].some(k=>visible(before,k)||visible(after,k)))return;
  return mark(event.params.uid,event.params.bookId,r=>r.collections?.some(k=>visible(before,k)||visible(after,k)),readOwnerLinks);
 }
 async function loan(event){
  const after=event.data?.after?.data(),before=event.data?.before?.data();
  // A deleted expiry job also covers a scheduler-released reservation.
  const job=after||before;
  if(!job?.loanId||!(after&&!before&&(job.kind==='loanRequest'||
    job.kind==='loanChanged'&&['cancelled','declined','returned','expired'].includes(job.transition))||
    !after&&job.kind==='expireRequest'))return;
  const record=(await db().doc('libraryLoansV1/'+job.loanId).get()).data();
  if(record)await mark(record.ownerUid,record.bookId,r=>r.borrowingAllowed&&r.collections?.includes('owned'));
 }
 return {book,connection,loan};
}
module.exports={sharedHead,sharedEvents,grantFor,guestVisibleChange};
