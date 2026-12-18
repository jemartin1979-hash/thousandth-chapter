'use strict';
const {liveWork}=require('./live-work');
const {createHash}=require('node:crypto');
const {channelChoices}=require('./alert-channels');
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
function discoveryAlerts({db,deliverAlert,project,now=Date.now}){
 const enabled=()=>project()==='thousandth-chapter-dev';
 const grant=uid=>db.doc('approvedUsers/'+uid);
 const prefs=uid=>db.doc('users/'+uid+'/preferences/notifications');
 const root=db.collection('libraryConnectionsV1'), work=db.collection('wishlistDiscoveryWorkV1');
 const opted=async uid=>{const [p,g]=await Promise.all([prefs(uid).get(),grant(uid).get()]);const c=channelChoices(p.data(),'wishlistMatch');return g.data()?.enabled===true&&(c.email||c.push)};
 const books=uid=>db.collection('users/'+uid+'/books');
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
  if(!after)return;
  const old=discoveryIdentity(before),next=discoveryIdentity(after);
  const changed=old.isbn!==next.isbn||old.work!==next.work;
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
  if(!await opted(guest)||!(await grant(owner).get()).data()?.enabled||!valid((await ref.get()).data())){if(!item.data().pass)await item.ref.delete();return}
  const wishes=await books(guest).where('wishlist','==',true).select('title','author','isbn').limit(10000).get();
  if(!wishes.docs.length){if(!item.data().pass)await item.ref.delete();return}
  const {ownerBookIds}=item.data(),fields=['title','author','isbn','owned','borrowed'];
  let inventory;
  if(ownerBookIds?.length){
   // Only IDs are queued. Resolve current state so late events, deletion and
   // removal from Owned cannot issue a stale match or expose private fields.
   const docs=await db.getAll(...ownerBookIds.map(key=>books(owner).doc(key)),{fieldMask:fields});
   inventory={docs:docs.filter(d=>d.data()?.owned===true)};
  }else{
   // A newly accepted connection, new wish, opt-in, legacy job or very large
   // overlapping import still needs a baseline.
   inventory=await books(owner).where('owned','==',true).select(...fields).limit(10000).get();
  }
  const editions=new Map(),works=new Map();
  for(const d of inventory.docs){if(d.data().borrowed)continue;const x=discoveryIdentity(d.data());if(x.isbn&&!editions.has(x.isbn))editions.set(x.isbn,d);if(x.work&&!works.has(x.work))works.set(x.work,d)}
  const candidates=[];
  for(const w of wishes.docs){
   const x=discoveryIdentity(w.data()),d=editions.get(x.isbn)||works.get(x.work);
   if(!d)continue;
   candidates.push({w,d,receipt:db.doc('wishlistMatchReceiptsV1/'+hash([guest,id,acceptedAt,w.id,x.isbn||x.work]))});
  }
  const fresh=[];
  // No private book data is included in the notification. Before sending, verify
  // every newly matched record and confirm that the current connection allows inventory.
  for(let i=0;i<candidates.length;i+=40){
   const batch=candidates.slice(i,i+40);
   const results=await Promise.all(batch.map(async a=>{
    if((await a.receipt.get()).exists)return null;
    const [w,b]=await Promise.all([a.w.ref.get(),a.d.ref.get()]);
    return w.data()?.wishlist===true&&b.data()?.owned===true&&!b.data().borrowed&&discoveryMatch(w.data(),b.data())?a.receipt:null;
   }));
   fresh.push(...results.filter(Boolean));
  }
  if(fresh.length&&await opted(guest)&&(await grant(owner).get()).data()?.enabled===true&&valid((await ref.get()).data())){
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
