'use strict';
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const disconnectKey=(id,row)=>hash(id+':'+row.createdAt+':'+row.acceptedAt);
const validPhoto=value=>typeof value==='string'&&value.length<=24000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
function publicProfile(p){
 const firstName=typeof p?.firstName==='string'?p.firstName.trim().slice(0,60):'',lastName=typeof p?.lastName==='string'?p.lastName.trim().slice(0,60):'';
 if(!firstName||!lastName)return null;
 return {firstName,lastName,photo:validPhoto(p.photo)?p.photo:''};
}
function profileConnections({db,HttpsError,project,readSubscriptionAccess,now=()=>Date.now()}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const approved=uid=>db.doc('approvedUsers/'+uid);
 const hasConnectionAccess=async(uid,tx)=>!readSubscriptionAccess||
  (await readSubscriptionAccess(uid,tx)).premiumFeatures.includes('connectedLibraries');
 const root=db.collection('libraryConnectionsV1');
 return async request=>{
  if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.');
  const uid=request.auth?.uid,email=String(request.auth?.token?.email||'').trim().toLowerCase(),data=request.data||{};
  if(!uid||request.auth.token.email_verified!==true||!email||(await approved(uid).get()).data()?.enabled!==true)fail('permission-denied','Verified approved account required.');
  const emailHash=hash(email),stamp=now();
  if(data.action==='list'){
   if(!await hasConnectionAccess(uid))fail('permission-denied','Connected Libraries requires Premium.');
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
  if(!['leave','revoke','editCollections','editRole','editBorrowing'].includes(data.action)||typeof data.id!=='string'||!/^[a-f0-9]{64}$/.test(data.id))fail('invalid-argument','Invalid connection action.');
  const ref=root.doc(data.id);
  return db.runTransaction(async tx=>{
   const [snap,grant]=await Promise.all([tx.get(ref),tx.get(approved(uid))]),r=snap.data();
   if(!r||grant.data()?.enabled!==true)fail('permission-denied','Connection unavailable.');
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
    if(r.borrowingAllowed!==data.allowed)tx.set(ref,{...r,borrowingAllowed:data.allowed});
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
    if(!Array.isArray(data.collections)||!data.collections.length||data.collections.length>3||new Set(data.collections).size!==data.collections.length||data.collections.some(k=>!['owned','tbr','wishlist'].includes(k)))fail('invalid-argument','Select valid shared lists.');
    const collections=['owned','tbr','wishlist'].filter(k=>data.collections.includes(k));
    if(JSON.stringify(collections)!==JSON.stringify(r.collections))tx.set(ref,{...r,collections,scopeUpdatedAt:stamp,...(!collections.includes('owned')?{borrowingAllowed:false}:{})});
    return {status:'accepted',collections};
   }
   const revoke=data.action==='revoke'&&r.ownerUid===uid,leave=data.action==='leave'&&r.status==='accepted'&&r.guestUid===uid;
   if(!revoke&&!leave)fail('permission-denied','Connection unavailable.');
   if(r.status==='accepted'){
    const recipient=revoke?r.guestUid:r.ownerUid;
    if(recipient&&recipient!==uid)tx.set(db.doc('libraryDisconnectEventsV1/'+disconnectKey(data.id,r)),{actorUid:uid,recipientUid:recipient,action:data.action,createdAt:stamp});
   }
   tx.delete(ref);return {status:revoke?'revoked':'removed'};
  });
 };
}
module.exports={profileConnections,publicProfile,disconnectKey};
