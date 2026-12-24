'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {lastFinished}=require('./finished-preview');
// Every field used by the current full inventory, contribution revision,
// Home previews, and loan eligibility. Private notes, signature photos,
// daily reading entries and position do not change the shared view.
// updatedAt stays here because shared inventory supports Updated sort.
const visibleFields=['rating','title','subtitle','author','isbn','publisher','published','pages','narrator','durationMinutes','genre','series','boxedSet','volume','language','edition','format','description','owned','borrowed','lendable','tbr','wishlist','signed','firstEdition','arc','cover','added','updatedAt','coverZoom','coverX','coverY'];
function sharedBookChanged(before,after){
 if(!before||!after)return !!before||!!after;
 // Full inventory substitutes the Firestore document updateTime when
 // updatedAt is absent or unrepresentable. A private edit then changes the
 // visible Updated sort even if no projected book field itself changed.
 const explicitUpdated=v=>typeof v==='string'&&v.length>0||v===true||typeof v==='number'&&Number.isFinite(v)&&v!==0;
 if(!explicitUpdated(before.updatedAt)||!explicitUpdated(after.updatedAt))return true;
 return visibleFields.some(k=>!isDeepStrictEqual(before[k],after[k]))||
  (before.status==='Reading')!==(after.status==='Reading')||lastFinished(before)!==lastFinished(after);
}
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
  if(!sharedBookChanged(before,after))return;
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
module.exports={sharedHead,sharedEvents,grantFor,sharedBookChanged};
