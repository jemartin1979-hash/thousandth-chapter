'use strict';
const {createHash}=require('node:crypto');
const {finishedPreview}=require('./finished-preview');
const hash=s=>createHash('sha256').update(s).digest('hex');
const disconnectKey=(id,row)=>hash(id+':'+row.createdAt+':'+row.acceptedAt);
const validPhoto=value=>typeof value==='string'&&value.length<=24000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
function publicProfile(p){
 const firstName=typeof p?.firstName==='string'?p.firstName.trim().slice(0,60):'',lastName=typeof p?.lastName==='string'?p.lastName.trim().slice(0,60):'';
 if(!firstName||!lastName)return null;
 return {firstName,lastName,photo:validPhoto(p.photo)?p.photo:''};
}
const HOME_SCOPES={recent:'recent',finished:'readHistory',reading:'readingStatus',tbr:'tbr',wishlist:'wishlist'};
// Same bounded image formats as the authorized full shared inventory.
// Never resolve an arbitrary URL on the server or expose filesystem paths.
function publicCover(value){
 if(typeof value!=='string'||!value)return null;
 if(value.length<=900000&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value))return value;
 if(value.length<=2048)try{
  const url=new URL(value);
  if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.href.length<=2048)return url.href;
 }catch{}
 return null;
}
function homeSharedProjection(book,kind,shareReading=kind==='reading'){
 const out={};for(const k of ['title','author','isbn','publisher','published','pages','genre','series','volume','language','edition','format','description','signed','firstEdition','arc']){const v=book[k];if(typeof v==='string')out[k]=v.slice(0,k==='description'?3000:1000);else if(typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))out[k]=v}
 const cover=publicCover(book.cover);
 if(cover){
  out.cover=cover;
  for(const [key,min,max] of [['coverZoom',1,3],['coverX',0,100],['coverY',0,100]]){
   const n=book[key];if(typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max)out[key]=n;
  }
 }
 if(kind==='recent')out.added=typeof book.added==='string'?book.added.slice(0,32):'';
 if(kind==='finished')out.sharedLastRead=(Array.isArray(book.readings)?book.readings.map(x=>typeof x?.finished==='string'?x.finished.slice(0,10):'').filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort().at(-1):'')||'';
 if(typeof book.rating==='number'&&Number.isInteger(book.rating*4)&&book.rating>0&&book.rating<=5)out.sharedOwnerRating=book.rating;
 if(shareReading&&book.status==='Reading')out.sharedReading=true;
 if(kind==='tbr'||kind==='wishlist')out[kind]=book[kind]===true;
 return out;
}
function selectHomeSharedBooks(rows,kind,limit,shareReading=kind==='reading'){const data=rows.map(b=>homeSharedProjection(b,kind,shareReading)).filter(b=>kind==='recent'?b.added:kind==='finished'?b.sharedLastRead:kind==='reading'?b.sharedReading:b[kind]);data.sort((a,b)=>kind==='recent'?b.added.localeCompare(a.added):kind==='finished'?b.sharedLastRead.localeCompare(a.sharedLastRead):String(a.title||'').localeCompare(String(b.title||'')));const books=data.slice(0,limit);
 // First preserve every selected title and every remote URL. Bound aggregate
 // embedded photo bytes, prioritizing the sorted first 20 Home slider books.
 // One row cannot create an unbounded response containing 100 full-size photos.
 let imageBytes=0,coversTruncated=false;
 for(const book of books){
  if(!/^data:/i.test(book.cover||''))continue;
  if(imageBytes+book.cover.length<=18*1024*1024){imageBytes+=book.cover.length;continue}
  delete book.cover;delete book.coverZoom;delete book.coverX;delete book.coverY;coversTruncated=true;
 }
 return {books,truncated:data.length>limit,...(coversTruncated?{coversTruncated:true}:{})}
}

function profileConnections({db,HttpsError,project,readSubscriptionAccess,finishedPreviewEnabled=false,now=()=>Date.now()}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const approved=uid=>db.doc('approvedUsers/'+uid);
 const hasConnectionAccess=async(uid,tx)=>!readSubscriptionAccess||
  (await readSubscriptionAccess(uid,tx)).premiumFeatures.includes('connectedLibraries');
 const root=db.collection('libraryConnectionsV1');
 return async request=>{
  if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.');
  const uid=request.auth?.uid,email=String(request.auth?.token?.email||'').trim().toLowerCase(),data=request.data||{};
  if(!uid||request.auth.token.email_verified!==true||!email||(data.action!=='homeRow'&&(await approved(uid).get()).data()?.enabled!==true))fail('permission-denied','Verified approved account required.');
  const emailHash=hash(email),stamp=now();
  if(data.action==='list'){
   if(!await hasConnectionAccess(uid))fail('permission-denied','Connected Libraries requires Premium.');
   if(data.sharedSync===1){
    // Only incoming, active grants. Never return another account's marker path
    // or use cached client permissions to establish authorization.
    const links=await root.where('guestUid','==',uid).limit(200).get();
    const {sharedHead}=require('./shared-changes');
    const incoming=await Promise.all(links.docs.map(async doc=>{
     const r=doc.data();
     if(r.status!=='accepted'||r.guestUid!==uid||!Array.isArray(r.collections)||!r.ownerUid)return null;
     if((await approved(r.ownerUid).get()).data()?.enabled!==true||!await hasConnectionAccess(r.ownerUid))return null;
     const [pref,sync]=await Promise.all([db.doc('users/'+r.ownerUid+'/preferences/library').get(),sharedHead(db,doc)]);
     const p=pref.data()||{};
     return {id:doc.id,direction:'incoming',status:'accepted',libraryName:String(p.libraryName||r.libraryName||'Personal Library').slice(0,100),
      ownerEmail:r.ownerEmail,collections:r.collections,role:r.role==='contributor'?'contributor':'viewer',
      borrowingAllowed:r.borrowingAllowed===true&&r.collections.includes('owned'),profile:publicProfile(p.userProfile),sync};
    }));
    return {sharedSync:1,connections:incoming.filter(Boolean).sort((a,b)=>a.libraryName.localeCompare(b.libraryName))};
   }
   const snaps=await Promise.all([root.where('ownerUid','==',uid),root.where('recipientHash','==',emailHash),root.where('guestUid','==',uid)].map(q=>q.limit(200).get()));
   const rows=new Map();
   for(const snap of snaps)for(const doc of snap.docs){
    const r=doc.data(),out=r.ownerUid===uid;
    if(!out&&!(r.status==='accepted'&&r.guestUid===uid)&&!(r.status==='pending'&&r.recipientHash===emailHash&&(!r.recipientUid||r.recipientUid===uid)))continue;
    rows.set(doc.id,r);
   }
   // Only a current authorized connection or incoming unexpired invitation reveals identity.
   const ids=[...new Set([...rows.values()].map(r=>r.status==='accepted'?(r.ownerUid===uid?r.guestUid:r.ownerUid):r.status==='pending'&&r.ownerUid!==uid&&r.expiresAt>stamp?r.ownerUid:null).filter(Boolean))];
   const profiles=new Map();
   await Promise.all(ids.map(async other=>{
    if((await approved(other).get()).data()?.enabled!==true||!await hasConnectionAccess(other))return;
    const pref=(await db.doc('users/'+other+'/preferences/library').get()).data();
    profiles.set(other,publicProfile(pref?.userProfile));
   }));
   return {connections:[...rows].map(([id,r])=>{
    const outgoing=r.ownerUid===uid,status=r.status==='pending'&&r.expiresAt<=stamp?'expired':r.status;
    const other=status==='accepted'?(outgoing?r.guestUid:r.ownerUid):status==='pending'&&!outgoing?r.ownerUid:null;
    const item={id,direction:outgoing?'outgoing':'incoming',status,libraryName:r.libraryName,ownerEmail:r.ownerEmail,collections:r.collections,role:r.role==='contributor'?'contributor':'viewer',expiresAt:status==='pending'?r.expiresAt:0,emailStatus:outgoing?r.delivery?.status||'not-sent':null,profile:profiles.get(other)||null};
    if(outgoing){item.recipientEmail=r.recipientEmail;item.borrowingAllowed=r.borrowingAllowed===true&&r.collections?.includes('owned')===true;}
    return item;
   }).sort((a,b)=>String(a.libraryName).localeCompare(String(b.libraryName)))};
  }
  if(data.action==='homeRow'){
   const scope=Object.hasOwn(HOME_SCOPES,data.kind)?HOME_SCOPES[data.kind]:null;
   if(!scope||typeof data.id!=='string'||!/^[a-f0-9]{64}$/.test(data.id))fail('invalid-argument','Invalid shared list.');
   return db.runTransaction(async tx=>{
    const r=(await tx.get(root.doc(data.id))).data();
    if(!r||r.status!=='accepted'||r.guestUid!==uid||!r.collections?.includes(scope)||(await tx.get(approved(r.ownerUid))).data()?.enabled!==true||(await tx.get(approved(uid))).data()?.enabled!==true)fail('permission-denied','This list is not shared with you.');
    if(!await hasConnectionAccess(uid,tx)||!await hasConnectionAccess(r.ownerUid,tx))
     fail('permission-denied','Shared Home rows require Premium for both accounts.');
    const source=db.collection('users/'+r.ownerUid+'/books');let query=source;
    if(finishedPreviewEnabled&&data.kind==='finished'&&data.preview===true&&data.all===true){
     const preview=await finishedPreview({db,tx,uid:r.ownerUid,source,now:stamp});
     const pref=await tx.get(db.doc('users/'+r.ownerUid+'/preferences/library'));
     const picked=selectHomeSharedBooks(preview.rows,'finished',20,r.collections.includes('readingStatus'));
     preview.persist?.();
     return {...picked,truncated:preview.truncated||picked.truncated,libraryName:String(pref.data()?.libraryName||r.libraryName||'Personal Library').slice(0,100)};
    }
    if(data.kind==='recent')query=query.orderBy('added','desc');
    if(data.kind==='reading')query=query.where('status','==','Reading');
    if(data.kind==='tbr'||data.kind==='wishlist')query=query.where(data.kind,'==',true);
    // Recent is already sorted by the indexed added field. A Home preview can
     // fetch the 20 displayed documents plus a single truncation sentinel.
     // Other kinds must preserve the existing title/reading-history sort.
     const cap=data.kind==='recent'&&data.preview===true&&data.all===true?20:data.kind==='finished'?1000:data.all===true?100:6;
    const snap=await tx.get(query.limit(cap+1)),pref=await tx.get(db.doc('users/'+r.ownerUid+'/preferences/library'));
    const picked=selectHomeSharedBooks(snap.docs.slice(0,cap).map(d=>d.data()),data.kind,data.all===true?(data.preview===true?20:100):6,r.collections.includes('readingStatus'));
    return {...picked,truncated:picked.truncated||snap.docs.length>cap,libraryName:String(pref.data()?.libraryName||r.libraryName||'Personal Library').slice(0,100)};
   });
  }
  if(!['setAccess','leave','revoke','editCollections','editRole','editBorrowing'].includes(data.action)||typeof data.id!=='string'||!/^[a-f0-9]{64}$/.test(data.id))fail('invalid-argument','Invalid connection action.');
  const ref=root.doc(data.id);
  return db.runTransaction(async tx=>{
   const [snap,grant]=await Promise.all([tx.get(ref),tx.get(approved(uid))]),r=snap.data();
   if(!r||grant.data()?.enabled!==true)fail('permission-denied','Connection unavailable.');
   if(data.action==='setAccess'){
    if(r.ownerUid!==uid||!r.guestUid||!['accepted','paused'].includes(r.status)||!['accepted','paused'].includes(data.status))
     fail('permission-denied','Only the library owner can pause or restore an accepted connection.');
    if(data.status==='accepted'&&((await tx.get(approved(r.guestUid))).data()?.enabled!==true||
      !await hasConnectionAccess(uid,tx)||!await hasConnectionAccess(r.guestUid,tx)))
     fail('permission-denied','Both readers need active library access to resume sharing.');
    if(data.status!==r.status)tx.set(ref,{...r,status:data.status,accessUpdatedAt:stamp});
    return {status:data.status};
   }
   if(['editRole','editCollections'].includes(data.action)&&(r.ownerUid!==uid||!r.guestUid||
    !await hasConnectionAccess(uid,tx)||!await hasConnectionAccess(r.guestUid,tx))){
    fail('permission-denied','Connected Libraries requires Premium for both accounts.');
   }
   if(data.action==='editBorrowing'){
    if(r.ownerUid!==uid||r.status!=='accepted'||!r.guestUid)fail('permission-denied','Only the library owner can change borrowing access.');
    if(typeof data.allowed!=='boolean')fail('invalid-argument','Choose whether this person may borrow books.');
    if(data.allowed&&(!r.collections?.includes('owned')||(await tx.get(approved(r.guestUid))).data()?.enabled!==true)){
     fail('failed-precondition','Share your Owned list with this person before allowing borrowing.');
    }
    if(data.allowed&&(!await hasConnectionAccess(uid,tx)||!await hasConnectionAccess(r.guestUid,tx))){
     fail('permission-denied','Borrowing requires Premium for both accounts.');
    }
    if(r.borrowingAllowed!==data.allowed)tx.set(ref,{...r,borrowingAllowed:data.allowed,borrowingUpdatedAt:stamp});
    return {borrowingAllowed:data.allowed};
   }
   if(data.action==='editRole'){
    if(r.ownerUid!==uid||r.status!=='accepted'||!r.guestUid||(await tx.get(approved(r.guestUid))).data()?.enabled!==true)fail('permission-denied','Only an approved owner may change contributor access.');
    if(!['viewer','contributor'].includes(data.role))fail('invalid-argument','Choose Viewer or Contributor.');
    if(r.role!==data.role)tx.set(ref,{...r,role:data.role,roleUpdatedAt:stamp});
    return {status:'accepted',role:data.role};
   }
   if(data.action==='editCollections'){
    if(r.ownerUid!==uid||r.status!=='accepted'||!r.guestUid||(await tx.get(approved(r.guestUid))).data()?.enabled!==true)fail('permission-denied','Connection unavailable.');
    if(!Array.isArray(data.collections)||!data.collections.length||data.collections.length>6||new Set(data.collections).size!==data.collections.length||data.collections.some(k=>!['owned','tbr','wishlist','recent','readHistory','readingStatus'].includes(k)))fail('invalid-argument','Select valid shared lists.');
    const collections=['owned','tbr','wishlist','recent','readHistory','readingStatus'].filter(k=>data.collections.includes(k));
    if(JSON.stringify(collections)!==JSON.stringify(r.collections))tx.set(ref,{...r,collections,scopeUpdatedAt:stamp,...(!collections.includes('owned')?{borrowingAllowed:false}:{})});
    return {status:'accepted',collections};
   }
   const revoke=data.action==='revoke'&&r.ownerUid===uid,leave=data.action==='leave'&&r.status==='accepted'&&r.guestUid===uid;
   if(!revoke&&!leave)fail('permission-denied','Connection unavailable.');
   if(['accepted','paused'].includes(r.status)){
    const recipient=revoke?r.guestUid:r.ownerUid;
    if(recipient&&recipient!==uid)tx.set(db.doc('libraryDisconnectEventsV1/'+disconnectKey(data.id,r)),{actorUid:uid,recipientUid:recipient,action:data.action,createdAt:stamp});
   }
   tx.delete(ref);return {status:revoke?'revoked':'removed'};
  });
 };
}
module.exports={profileConnections,publicProfile,disconnectKey,homeSharedProjection,selectHomeSharedBooks};


