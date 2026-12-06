'use strict';
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const MAX_DEVICES=20;
function pushEvent(before,after){
 if(!after)return null;
 // Trigger only on a new invitation (not delivery-status updates), or its acceptance.
 if(after.status==='pending'&&after.recipientUid&&(!before||before.status!=='pending'||before.createdAt!==after.createdAt))
  return {uid:after.recipientUid,kind:'connection-invitation',title:'New library invitation',body:'Open The Thousandth Chapter to review your invitation.'};
 if(after.status==='accepted'&&before?.status!=='accepted'&&after.ownerUid)
  return {uid:after.ownerUid,kind:'connection-accepted',title:'Library invitation accepted',body:'Open The Thousandth Chapter to view your connected libraries.'};
 return null;
}
function pushHandler({db,messaging,HttpsError,project,now=()=>Date.now()}){
 const error=(code,message)=>{throw new HttpsError(code,message)};
 const devices=db.collection('pushDevicesV1'),events=db.collection('pushEventsV1');
 const approved=async uid=>(await db.doc('approvedUsers/'+uid).get()).data()?.enabled===true;
 async function register(request){
  if(project()!=='thousandth-chapter-dev')error('failed-precondition','Development project only.');
  const uid=request.auth?.uid,data=request.data||{};
  if(!uid||request.auth.token?.email_verified!==true)error('permission-denied','Sign in with a verified account.');
  const {token,action,platform}=data;
  if(!['register','unregister'].includes(action)||typeof token!=='string'||token.length<20||token.length>4096||/\s/.test(token))error('invalid-argument','Invalid device token.');
  const ref=devices.doc(hash(token));
  if(action==='unregister'){
   await db.runTransaction(async tx=>{const current=await tx.get(ref);if(current.data()?.uid===uid)tx.delete(ref)});
   return {status:'disabled'};
  }
  if(!['android','web','ios'].includes(platform)||!await approved(uid))error('permission-denied','Account or platform unavailable.');
  // A token has exactly one active account association. Client cannot nominate a recipient UID.
  await db.runTransaction(async tx=>{
   const current=await tx.get(ref),own=await tx.get(devices.where('uid','==',uid).limit(MAX_DEVICES+1));
   if(current.data()?.uid!==uid&&own.size>=MAX_DEVICES)error('resource-exhausted','Device limit reached. Disable notifications on another device.');
   tx.set(ref,{uid,token,platform,lastSeen:now()});
  });
  return {status:'enabled'};
 }
 async function deliver(event){
  if(project()!=='thousandth-chapter-dev')return;
  const change=pushEvent(event.data?.before.data(),event.data?.after.data());
  if(!change||!await approved(change.uid))return;
  const log=events.doc(hash(event.id+'|'+change.uid+'|'+change.kind));
  const claimed=await db.runTransaction(async tx=>{const old=await tx.get(log);if(old.exists)return false;tx.set(log,{kind:change.kind,status:'sending',createdAt:now()});return true});
  if(!claimed)return;
  const snapshot=await devices.where('uid','==',change.uid).limit(MAX_DEVICES).get();
  let delivered=0,failed=0;
  for(const doc of snapshot.docs){
   const entry=doc.data();if(entry.uid!==change.uid||!entry.token||now()-entry.lastSeen>90*86400000)continue;
   // Check account association again before each send; dispatch contains no email, book or library data.
   const latest=(await doc.ref.get()).data();if(latest?.uid!==change.uid||latest?.token!==entry.token)continue;
   try{await messaging.send({token:entry.token,notification:{title:change.title,body:change.body},data:{section:'sharing',kind:change.kind},android:{notification:{channelId:'ttc-library'}},webpush:{fcmOptions:{link:'https://thousandth-chapter-dev.web.app/?section=sharing'}}});delivered++}
   catch(e){failed++;if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(e.code))await db.runTransaction(async tx=>{const current=await tx.get(doc.ref);if(current.data()?.uid===change.uid&&current.data()?.lastSeen===latest.lastSeen)tx.delete(doc.ref)})}
  }
  await log.set({status:'complete',delivered,failed,updatedAt:now()},{merge:true});
 }
 return {register,deliver};
}
module.exports={pushEvent,pushHandler};
