'use strict';
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(s).digest('hex');
const {disconnectKey}=require('./connections');
const {deviceNeedsRelease,alertDispatcher,channelChoices,notificationText,notificationRoute,notificationProfile}=require('./alert-channels');
const TTL=30*86400000;
const DIGEST_WINDOW=10*60*1000;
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
 const options=(kind,token,body,route,recipientUid)=>({token,notification:{title:'The Thousandth Chapter',body:body||copy[kind]},data:{kind,...notificationRoute(route),...(recipientUid?{recipientUid}:{})},android:{ttl:kind==='requiredUpdate'?300000:3600000,priority:'high',notification:{channelId:'ttc_library_alerts',sound:'default',icon:'ic_ttc_notification'}},apns:{headers:{'apns-expiration':String(Math.floor(now()/1000)+(kind==='requiredUpdate'?300:3600))},payload:{aps:{sound:'default'}}}});
 async function send(row,kind,body,allowRetry=false,route){
  if(!row?.token||row.expiresAt<=now()||!await approved(row.uid))return false;
  const device=ref(row.token),current=(await device.get()).data();
  if(current?.uid!==row.uid||current?.expiresAt<=now()||(kind==='requiredUpdate'&&!deviceNeedsRelease(current,route?.releaseVersion)))return false;
  try{await messaging.send(options(kind,row.token,body,route,row.uid));return true}
  catch(e){
   if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(e.code)){
    await db.runTransaction(async tx=>{const old=(await tx.get(device)).data();if(old?.uid===row.uid&&old.updatedAt===row.updatedAt)tx.delete(device)});
   }
   const knownCode=typeof e.code==='string'&&/^messaging\/[a-z-]{1,60}$/.test(e.code)?e.code:'unknown';
   console.warn('Native push provider rejected request',{kind,platform:row.platform==='ios'?'ios':row.platform==='android'?'android':'unknown',code:knownCode});
   if(allowRetry&&['messaging/server-unavailable','messaging/message-rate-exceeded','messaging/quota-exceeded','messaging/internal-error'].includes(e.code))throw e;
   return false;
  }
 }
 const deliverAlert=alertDispatcher({db,sendPush:send,now});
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
   const validDistributions=data.platform==='ios'?['ios']:['androidPlay','androidDev'];
   const distribution=validDistributions.includes(data.distribution)?data.distribution:(data.platform==='ios'?'ios':null);
   const version=typeof data.version==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(data.version)?data.version:null,build=Number.isSafeInteger(data.build)&&data.build>=0?data.build:0,installationId=typeof data.installationId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(data.installationId)?data.installationId:null;
   await db.runTransaction(async tx=>{
    const [old,devices,grant]=await Promise.all([tx.get(device),tx.get(root.where('uid','==',uid).limit(30)),tx.get(db.doc('approvedUsers/'+uid))]);
    if(grant.data()?.enabled!==true)fail('permission-denied','Account not approved.');
    const active=devices.docs.filter(d=>d.id!==device.id&&d.data().expiresAt>stamp);
    if(active.length>=10)fail('resource-exhausted','Too many registered devices.');
    for(const d of devices.docs)if(d.id!==device.id&&d.data().expiresAt<=stamp)tx.delete(d.ref);
    const prior=old.data(),same=prior?.uid===uid;const installed=version||(same?prior.version:null)||null,installedBuild=version?build:(same?prior.build:0)||0,install=installationId||(same?prior.installationId:null)||null;if(!same||prior.expiresAt<stamp+TTL-86400000||(distribution&&prior.distribution!==distribution)||installed!==prior.version||installedBuild!==prior.build||install!==prior.installationId)tx.set(device,{uid,token,platform:data.platform,distribution:distribution||(same?prior.distribution:null)||null,version:installed,build:installedBuild,installationId:install,updatedAt:stamp,expiresAt:stamp+TTL});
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
  let uid,kind,stamp,actor;
  // These changes share the existing access-change channel preferences.
  if(before&&after&&['accepted','paused'].includes(before.status)&&['accepted','paused'].includes(after.status)&&
     before.ownerUid===after.ownerUid&&before.guestUid===after.guestUid&&before.acceptedAt===after.acceptedAt){
   const changes=[];
   if(before.status!==after.status)changes.push(after.status==='paused'?'temporarily paused your access':'restored your access');
   if(before.role!==after.role)changes.push(after.role==='contributor'?'allowed contributions':'turned off contributions');
   if(JSON.stringify(before.collections)!==JSON.stringify(after.collections))changes.push('updated the lists shared with you');
   if(!!before.borrowingAllowed!==!!after.borrowingAllowed)changes.push(after.borrowingAllowed?'allowed borrowing':'turned off borrowing');
   if(!changes.length||!after.guestUid||after.ownerUid===after.guestUid||!await approved(after.guestUid))return;
   const live=(await db.doc('libraryConnectionsV1/'+event.params.id).get()).data();
   if(!live||['status','guestUid','ownerUid','acceptedAt','createdAt','role','collections','borrowingAllowed'].some(k=>JSON.stringify(after[k])!==JSON.stringify(live[k])))return;
   const owner=(await notificationProfile(db,after.ownerUid)||'The owner').slice(0,100);
   const library=(notificationText(after.libraryName)||'Shared Library').slice(0,100);
   const body=owner+' '+changes.join(' and ')+' for '+library+'.';
   await deliverAlert({uid:after.guestUid,kind:'sharingChanged',eventId:event.params.id+':sharing:'+event.id,
    body,route:{connectionId:event.params.id}});
   return;
  }
  if(!after&&['accepted','paused'].includes(before?.status)){
   // Only an authenticated, transactional removal identifies the actor. Legacy deletions
   // without a marker must not send a potentially self-directed notification.
   const marker=(await db.doc('libraryDisconnectEventsV1/'+disconnectKey(event.params.id,before)).get()).data();
   if(marker?.action==='revoke'&&marker.actorUid===before.ownerUid&&marker.recipientUid===before.guestUid){uid=before.guestUid;kind='revoked'}
   else if(marker?.action==='leave'&&marker.actorUid===before.guestUid&&marker.recipientUid===before.ownerUid){uid=before.ownerUid;kind='disconnected'}
   else return;
   if(uid===marker.actorUid)return;actor=marker.actorUid;stamp=before.acceptedAt;
  }else if(after?.status==='pending'&&after.createdAt!==before?.createdAt&&after.expiresAt>now()){
   uid=after.recipientUid;actor=after.ownerUid;kind='invitation';stamp=after.createdAt;
  }else if(before?.status==='pending'&&after?.status==='accepted'){
   uid=after.ownerUid;actor=after.guestUid;kind='accepted';stamp=after.acceptedAt;
  }else return;
  if(typeof uid!=='string'||!uid||!Number.isFinite(stamp)||!await approved(uid))return;
  const current=(await db.doc('libraryConnectionsV1/'+event.params.id).get()).data();
  if(['revoked','disconnected'].includes(kind)){if(current)return;}
  else if(current?.status!==after.status||current?.createdAt!==after.createdAt)return;
  const eventId=event.params.id+':'+kind+':'+stamp+(['revoked','disconnected'].includes(kind)?':'+before.createdAt:'');
  // The earlier release used these receipts. Eventarc can redeliver across a rollout.
  if((await db.doc('pushEventDeliveriesV1/'+hash(eventId)).get()).exists)return;
  const name=await notificationProfile(db,actor),library=notificationText((after||before)?.libraryName);
  const body=name?({invitation:name+' invited you to connect'+(library?' to '+library:'')+'.',accepted:name+' accepted your library invitation.',revoked:name+' revoked your access'+(library?' to '+library:'')+'.',disconnected:name+' disconnected from your shared library.'})[kind]:undefined;
  await deliverAlert({uid,kind,eventId,body,triggerAt:stamp,route:{connectionId:event.params.id}});
 }
 async function bookEvent(event,readOwnerLinks){
  if(project()!=='thousandth-chapter-dev')return;
  const {uid,bookId}=event.params||{},before=event.data?.before.data(),after=event.data?.after.data();
  const stamp=event.data?.after.updateTime?.toMillis();
  // Only a document creation is a book addition. Updating any existing record,
  // including its shared list memberships, must not generate a new-book alert.
  if(!uid||!bookId||before!==undefined||event.data?.before.exists===true||!after||!Number.isFinite(stamp)||typeof event.id!=='string')return;
  const added=['owned','tbr','wishlist'].filter(k=>after[k]===true);
  if(!added.length)return;
  const connections=readOwnerLinks?await readOwnerLinks():await db.collection('libraryConnectionsV1').where('ownerUid','==',uid).limit(51).get();
  // Most readers have no eligible connected-library recipient. There is no
  // user-visible result or delivery in this case, so there is no reason to
  // read the owner's approval document merely to decide to do nothing.
  // For every eligible recipient keep the original live grant and all
  // transaction checks, before any notification or receipt can be produced.
  const eligible=connections.docs.slice(0,51).filter(snapshot=>{
   const link=snapshot.data();
   return link?.guestUid&&link.guestUid!==uid&&link.status==='accepted'&&Number.isFinite(link.acceptedAt)&&link.acceptedAt<=stamp&&Array.isArray(link.collections)&&added.some(k=>link.collections.includes(k));
  });
  if(!eligible.length||!await approved(uid))return;
  const book=db.doc('users/'+uid+'/books/'+bookId);
  // Only accepted connections covering a newly added list qualify. Check live access and
  // list membership in the reservation transaction, including the original acceptance time.
  for(const snapshot of eligible){
   const link=snapshot.data(),guest=link.guestUid;
   const log=db.doc('pushEventDeliveriesV1/'+hash('book:'+event.id+':'+guest));
   const identity=db.doc('pushEventDeliveriesV1/'+hash(JSON.stringify(['book-created',uid,bookId,guest])));
   const immediate=await db.runTransaction(async tx=>{
    const bucket=Math.floor(now()/DIGEST_WINDOW);
    const digest=db.doc('sharedBookDigestsV1/'+hash(JSON.stringify([snapshot.id,guest,snapshot.data().acceptedAt,bucket])));
    const bookReceipt=digest.collection('books').doc(hash(bookId));
    const [saved,original,current,currentBook,ownerGrant,guestGrant,preferences]=await Promise.all([
     tx.get(log),tx.get(identity),tx.get(snapshot.ref),tx.get(book),tx.get(db.doc('approvedUsers/'+uid)),
     tx.get(db.doc('approvedUsers/'+guest)),tx.get(preferenceRef(guest))
    ]);
    const connection=current.data(),record=currentBook.data();
    if(ownerGrant.data()?.enabled!==true||guestGrant.data()?.enabled!==true||connection?.status!=='accepted'||connection.ownerUid!==uid||connection.guestUid!==guest||!Number.isFinite(connection.acceptedAt)||connection.acceptedAt>stamp||!Array.isArray(connection.collections)||!added.some(k=>connection.collections.includes(k)&&record?.[k]===true))return;
    // Preserve the first creation event for this stable copy and recipient. A replay
    // can retry its original delivery, but a delete/recreate cannot send it again.
    if(original.exists&&original.data()?.eventId!==event.id)return false;
    if(saved.exists){if(!original.exists)tx.set(identity,{eventId:event.id,createdAt:now()});return {push:saved.data()?.immediatePush===true,email:saved.data()?.immediateEmail===true}}
    const channels=channelChoices(preferences.data(),'bookAdded');
    const digestEmail=preferences.data()?.bookAddedDigest===true;
    const direct={push:channels.push,email:channels.email&&!digestEmail};
    // Digest documents are unnecessary for direct or disabled delivery.
    // Keep receipts and all authorization checks, and finish reads before writes.
    const [group,item]=digestEmail&&channels.email?await Promise.all([tx.get(digest),tx.get(bookReceipt)]):[];
    tx.set(identity,{eventId:event.id,createdAt:now()});
    tx.set(log,{kind:'bookAdded',createdAt:now(),immediatePush:direct.push,immediateEmail:direct.email});
    if(!group||item.exists||group.data()?.closed)return direct;
    const counts=group.data()?.counts||{push:0,email:0};
    tx.set(bookReceipt,{createdAt:now()});
    tx.set(digest,{uid:guest,ownerUid:uid,connectionId:snapshot.id,acceptedAt:connection.acceptedAt,
     collections:[...new Set([...(group.data()?.collections||[]),...added.filter(list=>connection.collections.includes(list)&&record[list]===true)])],counts:{push:counts.push,email:counts.email+1},
     dueAt:(bucket+1)*DIGEST_WINDOW});
    return direct;
   });
   if(immediate?.push||immediate?.email){
    // Recheck live sharing before exposing a title or authorizing replay.
    const [live,liveBook]=await Promise.all([snapshot.ref.get(),book.get()]);
    const connection=live.data(),record=liveBook.data();
    if(connection?.status!=='accepted'||connection.ownerUid!==uid||connection.guestUid!==guest||connection.acceptedAt!==snapshot.data().acceptedAt||!record||!await approved(uid))continue;
    const scopes=added.filter(k=>connection.collections?.includes(k)&&record[k]===true);if(!scopes.length)continue;
    const name=await notificationProfile(db,uid),title=notificationText(record.title),library=notificationText(connection.libraryName);
    const labels=scopes.map(k=>({owned:'Owned',tbr:'To Be Read',wishlist:'Wishlist'})[k]).join(', ');
    const body=name?name+' added '+(title?'“'+title+'”':'a book')+' to '+labels+(library?' in '+library:'')+' shared with you.':undefined;
    await deliverAlert({uid:guest,kind:'bookAdded',eventId:'book-immediate:'+event.id,allowPush:immediate.push,allowEmail:immediate.email,triggerAt:stamp,counts:{push:1,email:1},body,route:{connectionId:snapshot.id,bookId}});
   }
  }
 }
 async function flushDigests(){
  if(project()!=='thousandth-chapter-dev')return;
  const due=await db.collection('sharedBookDigestsV1').where('dueAt','<=',now()).limit(100).get();
  async function flush(item){
   // Close the window transactionally. A concurrent importer cannot change an alert in flight.
   const digest=await db.runTransaction(async tx=>{
    const row=(await tx.get(item.ref)).data();
    if(!row?.dueAt||row.dueAt>now())return null;
    tx.set(item.ref,{...row,closed:true});
    return row;
   });
   if(!digest)return;
   const connection=(await db.doc('libraryConnectionsV1/'+digest.connectionId).get()).data();
   if(connection?.status==='accepted'&&connection.ownerUid===digest.ownerUid&&connection.guestUid===digest.uid&&
       connection.acceptedAt===digest.acceptedAt&&digest.collections.every(list=>connection.collections?.includes(list))&&await approved(digest.ownerUid)){
    await deliverAlert({uid:digest.uid,kind:'bookAdded',eventId:item.id,counts:digest.counts});
   }
   // Removing dueAt retires the window while preserving its receipts against redelivery.
   await db.runTransaction(async tx=>{
    const row=(await tx.get(item.ref)).data();
    if(row?.closed){const {dueAt,...finished}=row;tx.set(item.ref,finished);}
   });
  }
  let firstError;
  for(const item of due.docs){
   try{await flush(item)}catch(error){firstError ||= error}
  }
  if(firstError)throw firstError;
 }
 async function retryAlertMail(){
  if(project()!=='thousandth-chapter-dev')return;
  const due=await db.collection('adminEmailIssues').where('nextAttempt','<=',now()).limit(100).get();
  await Promise.all(due.docs.map(item=>db.runTransaction(async tx=>{
   const job=(await tx.get(item.ref)).data();
   if(!['libraryAlert','betaApproval'].includes(job?.type)||job.status!=='pending'||job.nextAttempt>now())return;
   const {nextAttempt,...record}=job;
   if(now()-job.createdAt>=86400000){tx.set(item.ref,{...record,status:'expired'});return}
   const attempt=job.attempt+1;
   tx.set(item.ref,{...record,attempt,nextAttempt:now()+Math.min(3600000,600000*2**Math.min(attempt,3))});
  })));
 }
 return {callable,event,bookEvent,flushDigests,deliverAlert,retryAlertMail};
}
module.exports={pushService};
