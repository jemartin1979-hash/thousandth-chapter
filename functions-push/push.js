'use strict';
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const {disconnectKey}=require('./connections');
const TTL=30*86400000;
const copy={
 test:'This is your test notification.',
 invitation:'You have a new library connection invitation.',
 accepted:'A library connection invitation was accepted.',
 revoked:'Access to a shared library has ended.',
 disconnected:'A user disconnected from your shared library.',
 bookAdded:'A book was added to a list shared with you.'
};
function pushService({db,messaging,HttpsError,project,now=()=>Date.now()}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const root=db.collection('pushDevicesV1');
 const approved=async uid=>(await db.doc('approvedUsers/'+uid).get()).data()?.enabled===true;
 const preferenceRef=uid=>db.doc('users/'+uid+'/preferences/notifications');
 const valid=t=>typeof t==='string'&&t.length>=20&&t.length<=4096&&/^[A-Za-z0-9_:\-.]+$/.test(t);
 const ref=t=>root.doc(hash(t));
 const options=(kind,token)=>({token,notification:{title:'The Thousandth Chapter',body:copy[kind]},data:{kind},android:{ttl:3600000,priority:'high',notification:{channelId:'ttc_library_alerts',sound:'default',icon:'ic_ttc_notification'}},apns:{headers:{'apns-expiration':String(Math.floor(now()/1000)+3600)},payload:{aps:{sound:'default'}}}});
 async function send(row,kind){
  if(!row?.token||row.expiresAt<=now()||!await approved(row.uid))return false;
  const device=ref(row.token),current=(await device.get()).data();
  if(current?.uid!==row.uid||current?.expiresAt<=now())return false;
  try{await messaging.send(options(kind,row.token));return true}
  catch(e){
   if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(e.code)){
    await db.runTransaction(async tx=>{const old=(await tx.get(device)).data();if(old?.uid===row.uid&&old.updatedAt===row.updatedAt)tx.delete(device)});
   }
   return false;
  }
 }
 async function callable(request){
  if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.');
  const uid=request.auth?.uid, data=request.data||{},action=data.action,token=data.token;
  if(!uid||!valid(token))fail('invalid-argument','A signed-in device is required.');
  const device=ref(token);
  // Even a suspended account may unregister its own device.
  if(action==='unregister'){
   await db.runTransaction(async tx=>{const row=(await tx.get(device)).data();if(row?.uid===uid)tx.delete(device)});
   return {status:'disabled'};
  }
  if(request.auth.token.email_verified!==true||!await approved(uid))fail('permission-denied','An approved account is required.');
  if(action==='register'){
   if(!['android','ios'].includes(data.platform))fail('invalid-argument','Native device required.');
   const stamp=now();
   await db.runTransaction(async tx=>{
    const [old,devices,grant]=await Promise.all([tx.get(device),tx.get(root.where('uid','==',uid).limit(30)),tx.get(db.doc('approvedUsers/'+uid))]);
    if(grant.data()?.enabled!==true)fail('permission-denied','Account not approved.');
    const active=devices.docs.filter(d=>d.id!==device.id&&d.data().expiresAt>stamp);
    if(active.length>=10)fail('resource-exhausted','Too many registered devices.');
    for(const d of devices.docs)if(d.id!==device.id&&d.data().expiresAt<=stamp)tx.delete(d.ref);
    if(old.data()?.uid!==uid||old.data()?.expiresAt<stamp+TTL-86400000)tx.set(device,{uid,token,platform:data.platform,updatedAt:stamp,expiresAt:stamp+TTL});
   });
   return {status:'enabled'};
  }
  if(action!=='test')fail('invalid-argument','Unknown notification action.');
  const limit=db.doc('pushTestLimitsV1/'+hash(uid)),stamp=now();
  const row=await db.runTransaction(async tx=>{
   const [d,q]=await Promise.all([tx.get(device),tx.get(limit)]);
   const row=d.data(),old=q.data(),day=new Date(stamp).toISOString().slice(0,10);
   if(row?.uid!==uid||row.expiresAt<=stamp)fail('failed-precondition','Enable notifications first.');
   if((old?.lastAt||0)+60000>stamp||(old?.day===day&&old.count>=10))fail('resource-exhausted','Wait before sending another test notification.');
   tx.set(limit,{day,lastAt:stamp,count:old?.day===day?old.count+1:1});return row;
  });
  if(!await send(row,'test'))fail('unavailable','Push delivery was not accepted. Check device permission and try again.');
  return {status:'sent'};
 }
 async function event(event){
  if(project()!=='thousandth-chapter-dev')return;
  const before=event.data?.before.data(),after=event.data?.after.data();
  let uid,kind,stamp;
  if(!after&&before?.status==='accepted'){
   // Only an authenticated, transactional removal identifies the actor. Legacy deletions
   // without a marker must not send a potentially self-directed notification.
   const marker=(await db.doc('libraryDisconnectEventsV1/'+disconnectKey(event.params.id,before)).get()).data();
   if(marker?.action==='revoke'&&marker.actorUid===before.ownerUid&&marker.recipientUid===before.guestUid){uid=before.guestUid;kind='revoked'}
   else if(marker?.action==='leave'&&marker.actorUid===before.guestUid&&marker.recipientUid===before.ownerUid){uid=before.ownerUid;kind='disconnected'}
   else return;
   if(uid===marker.actorUid)return;stamp=before.acceptedAt;
  }else if(after?.status==='pending'&&after.createdAt!==before?.createdAt&&after.expiresAt>now()){
   uid=after.recipientUid;kind='invitation';stamp=after.createdAt;
  }else if(before?.status==='pending'&&after?.status==='accepted'){
   uid=after.ownerUid;kind='accepted';stamp=after.acceptedAt;
  }else return;
  if(typeof uid!=='string'||!uid||!Number.isFinite(stamp)||!await approved(uid))return;
  const current=(await db.doc('libraryConnectionsV1/'+event.params.id).get()).data();
  if(['revoked','disconnected'].includes(kind)){if(current)return;}
  else if(current?.status!==after.status||current?.createdAt!==after.createdAt)return;
  const log=db.doc('pushEventDeliveriesV1/'+hash(event.params.id+':'+kind+':'+stamp+(['revoked','disconnected'].includes(kind)?':'+before.createdAt:'')));
  const deliver=await db.runTransaction(async tx=>{
   const [prior,preferences]=await Promise.all([tx.get(log),tx.get(preferenceRef(uid))]);
   if(prior.exists)return false;
   tx.set(log,{kind,createdAt:now()});
   return preferences.data()?.[kind]!==false;
  });
  if(!deliver)return;
  const devices=await root.where('uid','==',uid).limit(30).get();
  await Promise.allSettled(devices.docs.map(d=>send(d.data(),kind)));
 }
 async function bookEvent(event){
  if(project()!=='thousandth-chapter-dev')return;
  const {uid,bookId}=event.params||{},before=event.data?.before.data(),after=event.data?.after.data();
  const stamp=event.data?.after.updateTime?.toMillis();
  if(!uid||!bookId||!after||!Number.isFinite(stamp)||typeof event.id!=='string')return;
  const added=['owned','tbr','wishlist'].filter(k=>after[k]===true&&before?.[k]!==true);
  if(!added.length||!await approved(uid))return;
  const connections=await db.collection('libraryConnectionsV1').where('ownerUid','==',uid).limit(51).get();
  const book=db.doc('users/'+uid+'/books/'+bookId);
  // Only accepted connections covering a newly added list qualify. Check live access and
  // list membership in the reservation transaction, including the original acceptance time.
  for(const snapshot of connections.docs){
   const guest=snapshot.data()?.guestUid;
   if(!guest||guest===uid||snapshot.data()?.status!=='accepted'||!await approved(guest))continue;
   const log=db.doc('pushEventDeliveriesV1/'+hash('book:'+event.id+':'+guest));
   const reserved=await db.runTransaction(async tx=>{
    const [saved,current,currentBook,ownerGrant,guestGrant,preferences]=await Promise.all([tx.get(log),tx.get(snapshot.ref),tx.get(book),tx.get(db.doc('approvedUsers/'+uid)),tx.get(db.doc('approvedUsers/'+guest)),tx.get(preferenceRef(guest))]);
    const connection=current.data(),record=currentBook.data();
    if(saved.exists||ownerGrant.data()?.enabled!==true||guestGrant.data()?.enabled!==true||connection?.status!=='accepted'||connection.ownerUid!==uid||connection.guestUid!==guest||!Number.isFinite(connection.acceptedAt)||connection.acceptedAt>stamp||!Array.isArray(connection.collections)||!added.some(k=>connection.collections.includes(k)&&record?.[k]===true))return false;
    tx.set(log,{kind:'bookAdded',createdAt:now()});return preferences.data()?.bookAdded!==false;
   });
   if(!reserved)continue;
   const devices=await root.where('uid','==',guest).limit(30).get();
   await Promise.allSettled(devices.docs.map(d=>send(d.data(),'bookAdded')));
  }
 }
 return {callable,event,bookEvent};
}
module.exports={pushService};
