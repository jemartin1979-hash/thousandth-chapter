'use strict';
const {liveWork}=require('./live-work');
const {createHash,randomUUID}=require('node:crypto');
const {channelChoices}=require('./alert-channels');
const {buildProjection,validProjection,keyIdentity,projectionRef}=require('./wishlist-projection');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const cleanISBN=s=>String(s).replace(/[^0-9X]/gi,'').toUpperCase();
function validISBN(s){if(/^97[89]\d{10}$/.test(s))return [...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0;if(/^\d{9}[\dX]$/.test(s))return [...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0;return false}
function normISBN(s){s=cleanISBN(s);if(s.length===10&&validISBN(s)){let p='978'+s.slice(0,9);return p+((10-[...p].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10)}return s}
const media=b=>/audio/i.test(b.format||'')?'audio':/ebook|e-book|kindle|digital/i.test(b.format||'')?'ebook':'physical';
function discoveryIdentity(b){
 const isbn=validISBN(cleanISBN(b?.isbn||''))?normISBN(b.isbn):'';
 const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/g,' ').trim();
 const title=clean(b?.title),author=clean(b?.author);
 return {isbn,work:title&&author?title+'|'+author:'',format:media(b||{})};
}
function discoveryMatch(a,b){const x=discoveryIdentity(a),y=discoveryIdentity(b);if(x.isbn&&x.isbn===y.isbn)return 'edition';return x.work&&x.work===y.work?'title':''}
// Derived wishlist projections are bounded in memory and may use a private,
// own-account, server-written hashed lookup. Each client has an isolated cache.
// Its revision is read from a private server-owned marker on EVERY delta scan.
const guestCaches=new WeakMap(), maxGuests=64, maxWishes=1000, maxBytes=96*1024, maxAge=6*60*60*1000;
const versionPattern=/^[0-9a-f-]{36}$/;
function cacheFor(db){
 let cache=guestCaches.get(db);
 if(!cache){cache=new Map();guestCaches.set(db,cache)}
 return cache;
}
function discoveryAlerts({db,deliverAlert,project,now=Date.now,cacheDeltas=false,persistDeltas=false,cacheOwnedBaselines=false,readAccess}){
 const enabled=()=>project()==='thousandth-chapter-dev';
 const grant=uid=>db.doc('approvedUsers/'+uid);
 const prefs=uid=>db.doc('users/'+uid+'/preferences/notifications');
 const root=db.collection('libraryConnectionsV1'), work=db.collection('wishlistDiscoveryWorkV1');
 // The derived projection never authorizes access. In the production
 // worker recheck both current Premium grants before the scan and delivery.
 const entitled=async(uid)=>!readAccess||(await readAccess(uid)).premiumFeatures?.includes('connectedLibraries')===true;
 const opted=async uid=>{const [p,g]=await Promise.all([prefs(uid).get(),grant(uid).get()]);const c=channelChoices(p.data(),'wishlistMatch');return g.data()?.enabled===true&&(c.email||c.push)};
 const books=uid=>db.collection('users/'+uid+'/books');
 const guestCache=cacheFor(db);
 // The separate server-only marker stores ONLY a random revision, not a UID,
 // title, ISBN, date, cover, or other personal book content. A stable hashed
 // path is needed to share invalidation across all warm function instances.
 const revisionRef=uid=>db.doc('wishlistDiscoveryVersionsV1/'+hash(['guest-wishlist-v1',uid]));
 // Separate server-written derived inventory: hashed match identities and IDs
 // only. One per owner, shared between authorized baseline jobs (never clients).
 // The same document is its invalidation fence; a seed transaction can never
 // overwrite a new generation. Existing recursive deletion covers this path.
 const ownerProjection=uid=>db.doc('users/'+uid+'/bookChangesV1/_server/projections/ownedDiscoveryV1');
 const ownedIdentity=b=>b?.owned===true&&!b.borrowed?discoveryIdentity(b):null;
 async function invalidateOwned(uid){
  if(!persistDeltas)return;
  // Avoid recreating derived documents after account deletion. Suspended
  // approvals still invalidate in case an administrator later restores them.
  await db.runTransaction(async tx=>{
   const access=(await tx.get(grant(uid))).data();
   if(access&&!access.deleting)tx.set(ownerProjection(uid),{version:randomUUID()});
  });
 }
 const inventoryFields=['title','author','isbn','owned','borrowed'];
 async function freshInventory(owner){
  const snap=await books(owner).where('owned','==',true).select(...inventoryFields).limit(10000).get();
  return snap.docs.filter(d=>!d.data().borrowed).map(d=>({id:d.id,ref:d.ref,identity:discoveryIdentity(d.data())}));
 }
 async function baselineInventory(owner){
  if(!persistDeltas||!cacheOwnedBaselines)return {rows:await freshInventory(owner)};
  const ref=ownerProjection(owner);
  let row;
  try{
   row=(await ref.get()).data();
   if(versionPattern.test(row?.version||'')&&validProjection(row,row.version,now())){
    return {salt:row.salt,rows:row.rows.map(r=>({...r,ref:books(owner).doc(r.id)}))};
   }
  }catch{
   // A missing/unreadable projection is never treated as an empty library.
   return {rows:await freshInventory(owner)};
  }
  const observed=row?.version??null,version=versionPattern.test(observed||'')?observed:randomUUID();
  const rows=await freshInventory(owner);
  const projection=buildProjection(version,rows,now());
  if(projection){
   try{
    await db.runTransaction(async tx=>{
     const [current,approval]=await Promise.all([tx.get(ref),tx.get(grant(owner))]);
     if((current.data()?.version??null)===observed&&approval.data()?.enabled===true&&!approval.data()?.deleting)tx.set(ref,projection);
    });
   }catch{/* A projection miss is optimization failure only, not match failure. */}
  }
  return {rows};
 }
 async function invalidateWishes(uid){
  guestCache.delete(uid);
  await revisionRef(uid).set({version:randomUUID()});
 }
 async function revision(uid){
  const ref=revisionRef(uid);
  try{
   let snap=await ref.get();
   if(!snap.exists){
    const version=randomUUID();
    try{await ref.create({version});return version}
    catch(error){
     if(error.code!==6&&error.code!=='already-exists')throw error;
     snap=await ref.get();
    }
   }
   const v=snap.data()?.version;
   return typeof v==='string'&&versionPattern.test(v)?v:null;
  }catch{
   // A failed marker read can only fall back to authoritative full matching,
   // never to a stale projection or a silent successful no-match.
   return null;
  }
 }
 async function freshWishes(guest){
  const rows=await books(guest).where('wishlist','==',true).select('title','author','isbn').limit(10000).get();
  return rows.docs.map(d=>({id:d.id,identity:discoveryIdentity(d.data())}));
 }
 function promote(uid,entry){
  guestCache.delete(uid);guestCache.set(uid,entry);
  while(guestCache.size>maxGuests)guestCache.delete(guestCache.keys().next().value);
 }
 async function deltaWishes(guest){
  if(!cacheDeltas&&!persistDeltas)return {rows:await freshWishes(guest)};
  const version=await revision(guest);
  if(!version)return {rows:await freshWishes(guest)};
  const prior=guestCache.get(guest);
  if(prior?.version===version&&now()>=prior.at&&now()-prior.at<maxAge){
   promote(guest,prior);return prior.promise;
  }
  // Tag the read with the revision observed BEFORE reading the collection.
  // A concurrent wishlist change invalidates that tag. A newly added wish also
  // triggers a fresh baseline against all connected inventory. Thus it cannot
  // be lost if an owner delta sees the older revision before the guest event.
  const entry={version,at:now()};
  entry.promise=(async()=>{
   if(persistDeltas){
    // Never use a durable projection from another version, account or schema.
    // Failure/corruption/expiry is a cache miss, not a no-match result.
    try{
     const saved=(await projectionRef(db,guest).get()).data();
     if(validProjection(saved,version,now()))return {rows:saved.rows,salt:saved.salt};
    }catch{}
   }
   const rows=await freshWishes(guest);
   if(persistDeltas)await seedProjection(guest,version,rows);
   if(rows.length>maxWishes||Buffer.byteLength(JSON.stringify(rows),'utf8')>maxBytes){
    if(guestCache.get(guest)===entry)guestCache.delete(guest);
   }
   return {rows};
  })().catch(error=>{
   if(guestCache.get(guest)===entry)guestCache.delete(guest);
   throw error;
  });
  promote(guest,entry);return entry.promise;
 }
 async function seedProjection(guest,version,rows){
  // The authoritative snapshot is tagged with the version read BEFORE it.
  // Commit only if the marker still matches and the account remains approved.
  // Since the account-deletion path disables approval before recursiveDelete,
  // a late trigger cannot recreate personal index data after deletion.
  const next=buildProjection(version,rows,now());
  if(!next)return;
  try{
   await db.runTransaction(async tx=>{
    const [marker,approval]=await Promise.all([tx.get(revisionRef(guest)),tx.get(grant(guest))]);
    if(marker.data()?.version===version&&approval.data()?.enabled===true&&!approval.data()?.deleting)
     tx.set(projectionRef(db,guest),next);
   });
  }catch{/* Optimization only: the authoritative scan remains the result. */}
 }
 async function baselineWishes(guest){
  if(!persistDeltas)return {rows:await freshWishes(guest)};
  const version=await revision(guest);
  const rows=await freshWishes(guest);
  if(version)await seedProjection(guest,version,rows);
  return {rows};
 }
 const eligible=r=>r?.status==='accepted'&&r.guestUid&&r.ownerUid&&r.ownerUid!==r.guestUid&&r.collections?.includes('owned');
 // Keep one serialized worker per connection so parallel ISBN scans cannot
 // race each other for a wishlist receipt. A baseline always wins over a delta.
 function combine(prior,request){
  const ids=prior.ownerBookIds&&request.ownerBookIds
   ?[...new Set([...prior.ownerBookIds,...request.ownerBookIds])]:null;
  return {...prior,ownerBookIds:ids&&ids.length<=300?ids:null};
 }
 async function enqueue(id,r,ownerBookId=null){
  if(!eligible(r)||!await opted(r.guestUid))return;
  const ref=work.doc(hash(['live',id,r.guestUid,r.acceptedAt]));
  const ownerBookIds=ownerBookId?[ownerBookId]:null;
  await liveWork(db,ref,{id,guest:r.guestUid,owner:r.ownerUid,acceptedAt:r.acceptedAt,ownerBookIds},scan,now,combine);
 }
 async function byUser(uid,direction,ownerBookId=null,readOwnerLinks){
  const rows=direction==='ownerUid'&&readOwnerLinks?await readOwnerLinks():await root.where(direction,'==',uid).limit(200).get();
  await Promise.all(rows.docs.map(d=>enqueue(d.id,d.data(),ownerBookId)));
 }
 async function bookEvent(event,readOwnerLinks){
  if(!enabled())return;
  const {uid}=event.params,before=event.data.before.data(),after=event.data.after.data();
  const old=discoveryIdentity(before),next=discoveryIdentity(after);
  const changed=old.isbn!==next.isbn||old.work!==next.work;
  const wasWish=before?.wishlist===true,isWish=after?.wishlist===true;
  // Invalidate even when notifications are off, the wish is deleted, or
  // its last valid identifier is removed. Await the write BEFORE the baseline.
  if(wasWish!==isWish||isWish&&changed)await invalidateWishes(uid);
  const ownerBefore=ownedIdentity(before),ownerAfter=ownedIdentity(after);
  // Invalidate before any owner delta can run, even for a deletion or a user
  // with no connected readers. Late events only invalidate a generation.
  if(!!ownerBefore!==!!ownerAfter||ownerAfter&&(ownerBefore.isbn!==ownerAfter.isbn||ownerBefore.work!==ownerAfter.work))await invalidateOwned(uid);
  if(!after)return;
  if(!next.isbn&&!next.work)return;
  if(after.wishlist===true&&(before?.wishlist!==true||changed)&&await opted(uid))await byUser(uid,'guestUid');
  if(after.owned===true&&!after.borrowed&&(before?.owned!==true||before?.borrowed||changed))await byUser(uid,'ownerUid',event.params.bookId,readOwnerLinks);
 }
 async function connectionEvent(event){
  if(!enabled())return;
  const before=event.data.before.data(),after=event.data.after.data();
  if(eligible(after)&&(!eligible(before)||before.acceptedAt!==after.acceptedAt))await enqueue(event.params.id,after);
 }
 async function preferenceEvent(event){
  if(!enabled()||event.params.preferenceId!=='notifications')return;
  const a=channelChoices(event.data.before.data(),'wishlistMatch'),b=channelChoices(event.data.after.data(),'wishlistMatch');
  if(!(a.email||a.push)&&(b.email||b.push)&&await opted(event.params.uid))await byUser(event.params.uid,'guestUid');
 }
 async function scan(item){
  const {id,guest,owner,acceptedAt}=item.data(),ref=root.doc(id);
  const valid=r=>eligible(r)&&r.guestUid===guest&&r.ownerUid===owner&&r.acceptedAt===acceptedAt;
  if(!await opted(guest)||!(await grant(owner).get()).data()?.enabled||!valid((await ref.get()).data())||!await entitled(guest)||!await entitled(owner)){guestCache.delete(guest);if(!item.data().pass)await item.ref.delete();return}
  const {ownerBookIds}=item.data();
  // Baselines still refresh the authoritative wishlist. For owner changes,
  // continue the existing exact-ID inventory delta; only guest-side baselines
  // can reuse the separately invalidated owner inventory projection.
  const {rows:wishes,salt}=ownerBookIds?.length?await deltaWishes(guest):await baselineWishes(guest);
  if(!wishes.length){if(!item.data().pass)await item.ref.delete();return}
  let inventory;
  if(ownerBookIds?.length){
   const docs=await db.getAll(...ownerBookIds.map(key=>books(owner).doc(key)),{fieldMask:inventoryFields});
   inventory={rows:docs.filter(d=>d.data()?.owned===true&&!d.data().borrowed).map(d=>({id:d.id,ref:d.ref,identity:discoveryIdentity(d.data())}))};
  }else{
   inventory=await baselineInventory(owner);
  }
  async function collect(inventory){
   const ownerSalt=inventory.salt,editions=new Map(),works=new Map();
   for(const d of inventory.rows){
    const x=salt?keyIdentity(salt,d.identity):d.identity;
    if(x.isbn&&!editions.has(x.isbn))editions.set(x.isbn,d);
    if(x.work&&!works.has(x.work))works.set(x.work,d);
   }
   const candidates=[];
   for(const w of wishes){
    const x=ownerSalt?keyIdentity(ownerSalt,w.identity):w.identity,d=editions.get(x.isbn)||works.get(x.work);
    if(!d)continue;
    candidates.push({w:books(guest).doc(w.id),wishId:w.id,d,key:w.identity.isbn||w.identity.work,identity:w.identity,receipt:salt?null:db.doc('wishlistMatchReceiptsV1/'+hash([guest,id,acceptedAt,w.id,w.identity.isbn||w.identity.work]))});
   }
   const fresh=[];let staleOwner=false;
   // No private book data is included in the notification. Verify each newly
   // matched record and the exact legacy receipt before sending.
   for(let i=0;i<candidates.length;i+=40){
    const batch=candidates.slice(i,i+40);
    const results=await Promise.all(batch.map(async a=>{
     let receipt=a.receipt,w;
     if(salt){
      w=await a.w.get();
      const current=discoveryIdentity(w.data()),hashed=keyIdentity(salt,current);
      if(w.data()?.wishlist!==true||hashed.isbn!==a.identity.isbn||hashed.work!==a.identity.work)return null;
      receipt=db.doc('wishlistMatchReceiptsV1/'+hash([guest,id,acceptedAt,a.wishId,current.isbn||current.work]));
     }
     if((await receipt.get()).exists)return null;
     const [live,b]=await Promise.all([w||a.w.get(),a.d.ref.get()]);
     const current=discoveryIdentity(live.data()),key=salt?keyIdentity(salt,current):current;
     if(ownerSalt){
      const liveIdentity=keyIdentity(ownerSalt,discoveryIdentity(b.data()));
      if(b.data()?.owned!==true||b.data().borrowed||liveIdentity.isbn!==a.d.identity.isbn||liveIdentity.work!==a.d.identity.work){
       staleOwner=true;return null;
      }
     }
     return live.data()?.wishlist===true&&(key.isbn||key.work)===a.key&&b.data()?.owned===true&&!b.data().borrowed&&discoveryMatch(live.data(),b.data())?receipt:null;
    }));
    fresh.push(...results.filter(Boolean));
   }
   return {fresh,staleOwner};
  }
  let {fresh,staleOwner}=await collect(inventory);
  // A selected cached record can change/depart before its invalidation event.
  // Rebuild once from current inventory so another matching copy is not lost.
  // New records missing from the projection are independently covered by
  // owner-ID delta events after the awaited invalidation.
  if(staleOwner)({fresh}=await collect({rows:await freshInventory(owner)}));
  if(fresh.length&&await opted(guest)&&(await grant(owner).get()).data()?.enabled===true&&valid((await ref.get()).data())&&await entitled(guest)&&await entitled(owner)){
   await deliverAlert({uid:guest,kind:'wishlistMatch',eventId:'discovery:'+item.id});
   for(let i=0;i<fresh.length;i+=400){const batch=db.batch();for(const receipt of fresh.slice(i,i+400))batch.set(receipt,{createdAt:now()});await batch.commit()}
  }
  if(!item.data().pass)await item.ref.delete();
 }
 async function flush(){
  if(!enabled())return;
  const due=await work.where('dueAt','<=',now()).limit(10).get();
  let failure;
  for(const item of due.docs){try{if(item.data().pass)await liveWork(db,item.ref,null,scan,now);else await scan(item)}catch(e){failure||=e}}
  if(failure)throw failure;
 }
 return {bookEvent,connectionEvent,preferenceEvent,flush};
}
module.exports={discoveryIdentity,discoveryMatch,discoveryAlerts};
