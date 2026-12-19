'use strict';
const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const templates = {
  invitation: 'You have a new library connection invitation.',
  accepted: 'A library connection invitation was accepted.',
  sharingChanged: 'Your shared library permissions have changed.',
  revoked: 'Access to a shared library has ended.',
  disconnected: 'A user disconnected from your shared library.',
  bookAdded: 'A list shared with you has new books.',
  requiredUpdate: 'A required update is available for The Thousandth Chapter.',
  readingGoal: 'You reached a reading goal milestone!',
  collectionGoal: 'You reached a physical collection goal milestone!',
  borrowedDue:'A borrowed book is due today. Open your library to see it.',
  wishlistMatch:'A book on your wishlist is available in a connected library.',
  testerRequest:'A verified reader is awaiting beta approval.',
  loanRequest: 'A connected reader requested to borrow a book.',
  loanChanged: 'A borrowing or lending request has been updated.',
  loanDue: 'A connected-library loan is due today.',
  loanOverdue: 'A connected-library loan is overdue.'
};
function channelChoices(preferences,kind) {
  const prefs = preferences || {};
  // Match the consumer app's actual defaults: every optional alert begins
  // OFF, including when the preference document or a field is absent.
  // The admin-only new-tester alert is not a consumer preference and retains
  // its existing owner default. The master switch mutes every channel.
  if(prefs.notificationsEnabled===false)return {push:false,email:false};
  const key=kind==='sharingChanged'?'revoked':kind;
  if(!Object.hasOwn(templates,key))return {push:false,email:false};
  return {
    push: typeof prefs[key] === 'boolean' ? prefs[key] : key==='requiredUpdate'||key==='testerRequest',
    email: typeof prefs['email_'+key] === 'boolean' ? prefs['email_'+key] : key==='requiredUpdate'
  };
}
const notificationText=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,360):'';
function deviceNeedsRelease(row,releaseVersion){const valid=/^\d{1,6}\.\d{1,6}\.\d{1,6}$/;if(!valid.test(row?.version||'')||!valid.test(releaseVersion||''))return false;const a=row.version.split('.').map(Number),b=releaseVersion.split('.').map(Number);for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]<b[i];return false}
function notificationRoute(route={}){
 const out={};for(const k of ['connectionId','bookId','loanId'])if(typeof route[k]==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(route[k]))out[k]=route[k];
 if(['borrowing','lending'].includes(route.direction))out.direction=route.direction;
 if(typeof route.releaseVersion==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(route.releaseVersion))out.releaseVersion=route.releaseVersion;
 return out;
}
async function notificationProfile(db,uid){
 if(!uid)return '';
 const p=(await db.doc('users/'+uid+'/preferences/library').get()).data()?.userProfile;
 const first=notificationText(p?.firstName),last=notificationText(p?.lastName);
 return first&&last?notificationText(first+' '+last):'';
}
function alertBody(kind,count) {
  if(kind==='bookAdded' && Number.isSafeInteger(count) && count>0)
    return count===1 ? 'One book was added to a list shared with you.' : count+' books were added to lists shared with you.';
  return templates[kind];
}
// Only trusted backend event handlers can reach this dispatcher. Recipient addresses
// and installed device tokens are always resolved server side.
function alertDispatcher({db,sendPush,now}) {
  return async function deliverAlert({uid,kind,eventId,emailEventId,platform,distribution,counts,body,route,allowEmail=true,allowPush=true,triggerAt}) {
    if(!Object.hasOwn(templates,kind)||!uid||!eventId) throw Error('Invalid alert event.');
    const detail=notificationRoute(route),personalized=notificationText(body);
    const triggeredAt=Number.isFinite(triggerAt)?triggerAt:now();
    const key=hash(JSON.stringify([uid,kind,eventId]));
    const log=db.doc('alertDeliveriesV2/'+key);
    const prefs=db.doc('users/'+uid+'/preferences/notifications');
    const approval=db.doc('approvedUsers/'+uid);
    const enabled=await db.runTransaction(async tx=>{
      const [prior,settings,grant]=await Promise.all([tx.get(log),tx.get(prefs),tx.get(approval)]);
      const choices=channelChoices(settings.data(),kind);
      const previous=prior.data();
      const push=choices.push && allowPush && platform!=='web' && (!counts || counts.push>0);
      // Invitation email is handled by the connection creation/resend callable.
      const email=choices.email && allowEmail && kind!=='invitation' && (!counts || counts.email>0);
      const permitted=grant.data()?.enabled===true;
      if(!previous)tx.set(log,{kind,triggeredAt,push:permitted&&push,email:permitted&&email,createdAt:now()});
      return {push:permitted&&push&&previous?.push!==false,email:permitted&&email&&previous?.email!==false,
        createdAt:previous?.createdAt??now()};
    });
    // Resend idempotency keys expire after 24 hours; never replay a stale notification.
    if(now()-enabled.createdAt>=86400000)return;
    const deliverPush=async()=>{
      if(!enabled.push)return;
      const devices=await db.collection('pushDevicesV1').where('uid','==',uid).limit(30).get();
      const eligible=devices.docs.filter(device=>{const row=device.data();return (!platform||row.platform===platform)&&(!distribution||row.distribution===distribution)&&row.expiresAt>now()&&(kind!=='requiredUpdate'||deviceNeedsRelease(row,detail.releaseVersion))});
      if(!eligible.length){console.info('No eligible registered push device',{kind,platform:platform||'any'});return}
      await Promise.all(eligible.map(async device=>{
        const row=device.data();
        const receipt=db.doc('alertPushReceiptsV2/'+hash(key+':'+device.id));
        const reserved=await db.runTransaction(async tx=>{
          if((await tx.get(receipt)).exists)return false;
          tx.set(receipt,{createdAt:now(),triggeredAt,submittedAt:now(),outcome:'reserved'});return true;
        });
        if(!reserved)return;
        let accepted;
        try{
          // An opt-out can arrive after an event, digest or device reservation.
          // Resolve the recipient's CURRENT setting directly before calling
          // the provider path (which separately rechecks token and approval).
          const latest=channelChoices((await prefs.get()).data(),kind);
          accepted=latest.push?await sendPush(row,kind,personalized||alertBody(kind,counts?.push),true,detail):false;
        }
        catch(error){
          // The provider rejected this attempt, or a preflight read failed before sending.
          await db.runTransaction(async tx=>{tx.delete(receipt)});
          throw error;
        }
        // Provider acceptance is not proof of device receipt. If recording the outcome
        // fails after sending, retain the reservation rather than risking duplicate push.
        try{await db.runTransaction(async tx=>{const prior=(await tx.get(receipt)).data();if(prior)tx.set(receipt,{...prior,outcome:accepted===true?'provider-accepted':'not-accepted',completedAt:now()})})}catch{console.warn('Could not record push outcome',{kind})}
      }));
    };
    const deliverEmail=async()=>{
      if(!enabled.email)return;
      const emailKey=emailEventId ? hash(JSON.stringify([uid,kind,emailEventId])) : key;
      // The existing secret-bound email function listens to this private collection.
      // Access notices use only the server-generated, bounded plain-text description.
      const job=db.doc('adminEmailIssues/library-alert-'+emailKey);
      const day=new Date(now()).toISOString().slice(0,10);
      const quota=db.doc('alertEmailLimitsV2/'+day);
      const personal=db.doc('alertEmailLimitsV2/'+day+'-'+hash(uid));
      await db.runTransaction(async tx=>{
        const [old,global,account]=await Promise.all([tx.get(job),tx.get(quota),tx.get(personal)]);
        if(old.exists)return;
        const record={type:'libraryAlert',uid,kind,triggeredAt,createdAt:now(),attempt:0};
        if((kind==='sharingChanged'||kind==='revoked')&&personalized)record.sharingNotice=personalized;
        if(counts)record.count=counts.email;
        if((global.data()?.count||0)>=80||(account.data()?.count||0)>=20){
          tx.set(job,{...record,status:'limited'});return;
        }
        tx.set(quota,{count:(global.data()?.count||0)+1});
        tx.set(personal,{count:(account.data()?.count||0)+1});
        tx.set(job,{...record,status:'pending',nextAttempt:now()+600000});
      });
    };
    const attempts=await Promise.allSettled([deliverPush(),deliverEmail()]);
    for(const attempt of attempts)if(attempt.status==='rejected')throw attempt.reason;
  };
}
module.exports={deviceNeedsRelease,channelChoices,alertBody,alertDispatcher,notificationText,notificationRoute,notificationProfile};
