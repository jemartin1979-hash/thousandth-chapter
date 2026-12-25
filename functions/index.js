const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { randomUUID, createHash } = require('node:crypto');
initializeApp();
const {requireOwner,testerByEmail} = require('./beta-owner');
const {checkedPlatforms,instructions} = require('./beta-email');
const apiKey = defineSecret('RESEND_API_KEY');
const {adminGateway}=require('./admin-gateway');
const privateAdmin=(request,endpoint)=>adminGateway(request,endpoint,reject);
const db = getFirestore();
const {guardMaintenance,guarded:wrapMaintenance}=require('./maintenance');
const guarded=handler=>wrapMaintenance(db,HttpsError,handler);
const DAY = 86400000, COOLDOWN = 600000, MAX_USER = 10;
// Independent daily delivery reservations, totaling the former shared 80-message
// ceiling. Public requests cannot consume authenticated or owner mail capacity.
// Connection mail keeps its own 10-message allocation in connections.js.
const MAIL_CAPS = Object.freeze({invitation:10, reset:10, verify:20, status:15, betaApproval:10, feedback:5});
const MAX_GLOBAL = MAIL_CAPS.invitation;
const mailBudget = (kind,day) => db.doc('invitationEmailLimits/'+(kind==='invitation'?'global':kind+'-global')+'-'+day);
const hash = s => createHash('sha256').update(s).digest('hex');
const reject = (code, text, details) => { throw new HttpsError(code, text, details); };
exports.sendInvitation = onCall({region:'us-central1', secrets:[apiKey], maxInstances:2, timeoutSeconds:30}, async request => {
  request=privateAdmin(request,'sendInvitation');
  if (process.env.GCLOUD_PROJECT !== 'thousandth-chapter-dev') reject('failed-precondition','Development project only.');
  const auth = request.auth;
  if (!auth || auth.token.email_verified !== true || typeof auth.token.email !== 'string') reject('permission-denied','Sign in with a verified account.');
  await requireOwner(request, {auth:getAuth(), db, fail:reject});
  let platforms = checkedPlatforms(request.data?.platforms || ['web'], reject);
  const email = typeof request.data?.email === 'string' ? request.data.email.trim().toLowerCase() : '';
  const action = request.data?.action;
  if (!['create','resend'].includes(action) || email.length > 254 || !/^[a-z0-9.!#$%&'*+=?^_\x60{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(email) || email === auth.token.email.toLowerCase()) reject('invalid-argument','Enter a valid recipient email address.');
  const tester = await testerByEmail(getAuth(), email);
  const now=Date.now(), day=new Date(now).toISOString().slice(0,10), attempt=randomUUID();
  const approval=db.doc('approvedUsers/'+auth.uid), invite=db.doc('invitations/'+email);
  const daily=mailBudget('invitation',day), userDaily=db.doc('invitationEmailLimits/user-'+hash(auth.uid)+'-'+day), recipient=db.doc('invitationEmailLimits/recipient-'+hash(email));
  await db.runTransaction(async tx => {
    const [a,i,g,u,r,config,testerAccess]=await Promise.all([
      ...[approval,invite,daily,userDaily,recipient,db.doc('appConfig/registration')].map(ref=>tx.get(ref)),
      tester?.uid ? tx.get(db.doc('approvedUsers/'+tester.uid)) : null
    ]);
    if(config.data()?.mode==='closed') reject('failed-precondition','Registration is closed.');
    if(tester?.disabled || testerAccess?.data()) reject('failed-precondition','This account already has an access record. Manage its existing access.');
    if (a.data()?.enabled !== true) reject('permission-denied','This account cannot send invitations.');
    const previous=i.data();
    if (previous && (previous.createdBy!==auth.uid || previous.status==='accepted')) reject('failed-precondition','Invitation unavailable.');
    if (action==='resend' && (!previous || previous.status!=='pending' || previous.expiresAt<=now)) reject('failed-precondition','Only active pending invitations can be resent.');
    if (action==='create' && previous?.status==='pending' && previous.expiresAt>now) reject('already-exists','An active invitation already exists. Use Resend invitation.');
    if ((r.data()?.lastAt||0)+COOLDOWN>now) reject('resource-exhausted','Please wait ten minutes before emailing this address again.');
    if ((g.data()?.count||0)>=MAX_GLOBAL || (u.data()?.count||0)>=MAX_USER) reject('resource-exhausted','Daily invitation email limit reached. Try tomorrow.');
    tx.set(daily,{count:FieldValue.increment(1),day},{merge:true});
    tx.set(userDaily,{count:FieldValue.increment(1),day},{merge:true});
    tx.set(recipient,{lastAt:now});
    const delivery={status:'sending',attempt,requestedAt:FieldValue.serverTimestamp()};
    if(action==='resend') {
      platforms = previous.platforms || ['web'];
      tx.update(invite,{delivery});
    }
    else tx.set(invite,{email,platforms,status:'pending',expiresAt:now+7*DAY,createdBy:auth.uid,createdAt:FieldValue.serverTimestamp(),delivery});
  });
  const link='https://thousandth-chapter-dev.web.app/?invite='+encodeURIComponent(email);
  const subject='Your beta invitation to The Thousandth Chapter';
  const text='You are invited to test The Thousandth Chapter. Sign in or register with this email address.\n\n'+instructions(platforms)+'\n\nApp registration: '+link+'\n\nThis invitation expires in seven days. You may ignore this email if you did not expect it.';
  let state='failed', providerId='';
  try {
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-invite-'+attempt},body:JSON.stringify({from:'The Thousandth Chapter <invitations@thethousandthchapter.com>',to:[email],subject,text}),signal:AbortSignal.timeout(12000)});
    if(response.ok){const result=await response.json(); if(typeof result.id==='string'){state='sent';providerId=result.id;}}
    else if(response.status>=500) state='sending';
  } catch { state='sending'; }
  await db.runTransaction(async tx=>{const current=await tx.get(invite);if(current.data()?.delivery?.attempt===attempt)tx.update(invite,{delivery:{status:state,attempt,providerId,requestedAt:current.data().delivery.requestedAt,updatedAt:FieldValue.serverTimestamp()}})});
  if(state!=='sent') await recordAdminIssue('provider');
  if(state==='failed') reject('unavailable','Invitation saved, but the email provider rejected the request. Check email configuration or resend later.');
  return {status:state};
});

 // Authentication action links are generated and redeemed by Firebase; Resend only transports them.
// IANA documentation and non-public DNS suffixes cannot receive genuine TTC
// account email. Reject before Firestore reservations, Auth lookup, link creation
// or Resend; keep anonymous reset replies indistinguishable from unknown accounts.
const reservedAccountEmail=email=>{
  const domain=String(email).slice(String(email).lastIndexOf('@')+1).toLowerCase().replace(/\.$/,'');
  return ['example.com','example.net','example.org','example.edu','example','invalid','test','localhost','local','onion','alt','home.arpa'].some(name=>domain===name||domain.endsWith('.'+name));
};
exports.sendAccountEmail = onCall({region:'us-central1',secrets:[apiKey],maxInstances:2,timeoutSeconds:30},async request=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev') reject('failed-precondition','Development project only.');
  const action=request.data?.action;
  if(!['verify','reset'].includes(action)) reject('invalid-argument','Invalid email action.');
  const verification=action==='verify';
  if(verification&&!request.auth) reject('unauthenticated','Sign in first.');
  const email=String(verification?request.auth.token.email||'':request.data?.email||'').trim().toLowerCase();
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reject('invalid-argument','Enter a valid email address.');
  if(reservedAccountEmail(email)){
    if(verification) reject('failed-precondition','Use a real email address to verify your TTC account.');
    return {status:'requested'};
  }
  const now=Date.now(),day=new Date(now).toISOString().slice(0,10);
  const identity=verification?request.auth.uid:(request.rawRequest?.ip||'unknown');
  // Reset requests are throttled before looking up a user; only a real eligible
  // account consumes a delivery reservation. Unlisted addresses receive the same reply.
  const requestBudget=verification?mailBudget(action,day):db.doc('accountEmailLimits/reset-requests-'+day);
  const refs=[requestBudget,db.doc('accountEmailLimits/'+action+'-actor-'+hash(identity)+'-'+day),db.doc('accountEmailLimits/'+action+'-recipient-'+hash(email))];
  const permitted=await db.runTransaction(async tx=>{
    const [g,a,r]=await Promise.all(refs.map(ref=>tx.get(ref)));
    if((g.data()?.count||0)>=(verification?MAIL_CAPS.verify:80)||(a.data()?.count||0)>=5||(r.data()?.lastAt||0)+60000>now||(r.data()?.day===day&&(r.data()?.count||0)>=5)) return false;
    tx.set(refs[0],{count:FieldValue.increment(1),day},{merge:true});
    tx.set(refs[1],{count:FieldValue.increment(1),day},{merge:true});
    tx.set(refs[2],{lastAt:now,day,count:r.data()?.day===day?(r.data()?.count||0)+1:1});
    return true;
  });
  if(!permitted){if(verification) reject('resource-exhausted','Please wait before requesting another verification email.');return {status:'requested'};}
  try{
    const admin=getAuth();
    const user=verification?await admin.getUser(request.auth.uid):await admin.getUserByEmail(email);
    if(user.disabled||user.email?.toLowerCase()!==email||(verification&&user.emailVerified)) return {status:'requested'};
    if(!verification){
      const delivery=mailBudget('reset',day);
      const reserved=await db.runTransaction(async tx=>{
        const prior=await tx.get(delivery);
        if((prior.data()?.count||0)>=MAIL_CAPS.reset)return false;
        tx.set(delivery,{count:FieldValue.increment(1),day},{merge:true});return true;
      });
      if(!reserved)return {status:'requested'};
    }
    const link=verification?await admin.generateEmailVerificationLink(user.email):await admin.generatePasswordResetLink(user.email);
    const subject=verification?'Verify your email — The Thousandth Chapter':'Reset your password — The Thousandth Chapter';
    const instruction=verification?'Verify your email address to open your library.':'Use this secure link to reset your password.';
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-account-'+randomUUID()},body:JSON.stringify({from:'The Thousandth Chapter <accounts@thethousandthchapter.com>',to:[user.email],subject,text:instruction+'\n'+link+'\nIf you did not request this, ignore this email.'}),signal:AbortSignal.timeout(12000)});
    if(!response.ok){console.warn('ttc.account_email_provider_rejection',{operation:action,status:response.status});await recordAdminIssue('provider');if(verification) reject('unavailable','Email provider did not accept the request. Try again later.');}
    return {status:verification?'sent':'requested'};
  }catch(e){if(e.code!=='auth/user-not-found'&&!(e instanceof HttpsError))await recordAdminIssue('backend');if(verification) reject('unavailable','Unable to send verification email. Try again later.');return {status:'requested'};}
});

 // Status emails are server-generated only, with fixed templates and no arbitrary recipient/body.
const APP_URL='https://app.thethousandthchapter.com/';
const NOTICE={
  pending:['accounts','Your access request was received','Your email is verified and your access request is awaiting approval. We will email you when a decision is made.'],
  declined:['accounts','Your access request was declined','Your access request was declined. You do not have access to a library at this time.'],
  approved:['accounts','Your account is approved','Your access request has been approved. Sign in to start your own library.'],
  welcome:['accounts','Welcome to The Thousandth Chapter','Your account is ready. Sign in to start your own library.'],
  acceptedInvite:['notifications','Your invitation was accepted','Someone you invited has accepted your invitation. Open My Invitations to see its status.'],
  declinedInvite:['notifications','Your invitation was declined','Someone you invited has declined your invitation. Open My Invitations to see its status.']
};
async function statusEmail(uid,kind,eventId,expectedEmail){
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const user=await getAuth().getUser(uid).catch(e=>{if(e.code==='auth/user-not-found')return null;throw e});
  if(!user||user.disabled||!user.emailVerified||!user.email||(expectedEmail&&user.email.toLowerCase()!==expectedEmail.toLowerCase()))return;
  const [sender,subject,message]=NOTICE[kind], id=hash(kind+':'+uid+':'+eventId);
  const log=db.doc('statusEmailDeliveries/'+id), day=new Date().toISOString().slice(0,10);
  const budget=mailBudget('status',day);
  const reserved=await db.runTransaction(async tx=>{
    const [existing,limit]=await Promise.all([tx.get(log),tx.get(budget)]);
    if(existing.data())return false;
    if((limit.data()?.count||0)>=MAIL_CAPS.status){tx.set(log,{kind,status:'rate-limited',createdAt:FieldValue.serverTimestamp()});return false;}
    tx.set(budget,{count:FieldValue.increment(1),day},{merge:true});
    tx.set(log,{kind,status:'sending',createdAt:FieldValue.serverTimestamp()});return true;
  });
  if(!reserved)return;
  let state='failed',providerId='';
  try{
    const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-status-'+id},body:JSON.stringify({from:'The Thousandth Chapter <'+sender+'@thethousandthchapter.com>',to:[user.email],subject:subject+' — The Thousandth Chapter',text:message+'\n\n'+APP_URL+'\n\nIf you were not expecting this message, you can ignore it.'}),signal:AbortSignal.timeout(12000)});
    if(res.ok){const body=await res.json();if(typeof body.id==='string'){state='sent';providerId=body.id;}}
    else if(res.status>=500)state='unknown';
  }catch{state='unknown';}
  await log.set({status:state,providerId,updatedAt:FieldValue.serverTimestamp()},{merge:true});
  if(state!=='sent')await recordAdminIssue('provider');
}
const eventOptions={region:'us-central1',secrets:[apiKey],maxInstances:2,timeoutSeconds:30};
exports.notifyAccessRequest=onDocumentWritten({...eventOptions,timeoutSeconds:60,document:'accessRequests/{uid}'},async event=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const before=event.data?.before.data(),after=event.data?.after.data();
  if(!after||typeof after.email!=='string'||before?.status===after.status)return;
  if(!before&&after.status==='pending'){
    const user=await getAuth().getUser(event.params.uid).catch(e=>{if(e.code==='auth/user-not-found')return null;throw e});
    if(user&&!user.disabled&&user.emailVerified&&user.email?.toLowerCase()===after.email.toLowerCase()){
      await statusEmail(event.params.uid,'pending',event.id,after.email);
      await adminAlert('access',event.id);
    }
  }
  else if(before?.status==='pending'&&after.status==='declined'){
    const grant=await db.doc('approvedUsers/'+event.params.uid).get();
    if(grant.data()?.enabled!==true)await statusEmail(event.params.uid,'declined',event.id,after.email);
  }
});
exports.notifyAccountApproval=onDocumentWritten({...eventOptions,document:'approvedUsers/{uid}'},async event=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const before=event.data?.before.data(),after=event.data?.after.data();
  if(after?.enabled!==true||before?.enabled===true||typeof after.email!=='string')return;
  const request=await db.doc('accessRequests/'+event.params.uid).get();
  const kind=request.data()?.status==='pending'||request.data()?.status==='approved'?'approved':'welcome';
  await statusEmail(event.params.uid,kind,event.id,after.email);
});
exports.notifyInvitationResponse=onDocumentWritten({...eventOptions,document:'invitations/{email}'},async event=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const before=event.data?.before.data(),after=event.data?.after.data();
  if(before?.status!=='pending'||!['accepted','declined'].includes(after?.status)||typeof before.createdBy!=='string'||after.createdBy!==before.createdBy)return;
  const grant=await db.doc('approvedUsers/'+before.createdBy).get();
  if(grant.data()?.enabled===true)await statusEmail(before.createdBy,after.status==='accepted'?'acceptedInvite':'declinedInvite',event.id,grant.data().email);
});

 // Developer-only alerts: fixed destination, no customer data or action links, separate reserved budget.
const ADMIN_NOTICE={
 access:['New access request','A verified user requested access. Review pending accessRequests in the development Firebase Console.'],
 provider:['Email submission problem','An email submission failed or its provider acceptance is uncertain. Review Resend and Firebase logs.'],
 backend:['Account email backend error','An unexpected account-email operation failed. Review Cloud Functions logs.'],
 limit:['Daily email limit reached','The development transactional email budget reached its daily limit. Review email usage for unusual activity.']
};
async function recordAdminIssue(kind){
  try{const day=new Date().toISOString().slice(0,10);await db.doc('adminEmailIssues/'+kind+'-'+day).set({kind,day},{merge:true});}catch(e){/* Do not interrupt account operations for auxiliary alert errors. */}
}
function approvalDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const date = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return [date.year, date.month, date.day].join('-');
}
function limitNotice(category, day, count, cap) {
  const labels = {betaApproval:'Beta approvals', invitation:'Invitations', reset:'Password resets',
    verify:'Email verifications', status:'Account status', feedback:'Feedback', connection:'Library connections'};
  const label = labels[category];
  const zone = category === 'betaApproval' ? 'Oklahoma time' : 'UTC';
  return [label+' daily limit reached ('+count+'/'+cap+')',
    label+' used '+count+' of '+cap+' slots for '+day+' ('+zone+'). This category resets at midnight '+zone+
    '. Other email categories have separate limits. This counts reservations, not confirmed deliveries. Check delivery status before retrying.'];
}
async function adminAlert(kind,eventId,notice=ADMIN_NOTICE[kind]){
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev'||!ADMIN_NOTICE[kind])return;
  const day=new Date().toISOString().slice(0,10),id=hash(kind+':'+eventId);
  const record=db.doc('adminEmailDeliveries/'+id),quota=db.doc('adminEmailLimits/'+day);
  const allowed=await db.runTransaction(async tx=>{
    const [prior,limit]=await Promise.all([tx.get(record),tx.get(quota)]);
    if(prior.data())return false;
    if((limit.data()?.count||0)>=5){tx.set(record,{kind,status:'rate-limited',createdAt:FieldValue.serverTimestamp()});return false;}
    tx.set(quota,{count:FieldValue.increment(1),day},{merge:true});
    tx.set(record,{kind,status:'sending',createdAt:FieldValue.serverTimestamp()});return true;
  });
  if(!allowed)return;
  let status='failed',providerId='';
  try{
    const [subject,message]=notice;
    const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-admin-'+id},body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:['admin@thethousandthchapter.com'],subject:'[Development] '+subject,text:message+'\n\nhttps://console.firebase.google.com/project/thousandth-chapter-dev/overview'}),signal:AbortSignal.timeout(12000)});
    if(res.ok){const result=await res.json();if(typeof result.id==='string'){status='sent';providerId=result.id;}}else if(res.status>=500)status='unknown';
  }catch{status='unknown';}
  await record.set({status,providerId,updatedAt:FieldValue.serverTimestamp()},{merge:true});
}
const accountAlertText={
 sharingChanged:'Your shared library permissions have changed.',
 accepted:'A library connection invitation was accepted.',
 revoked:'Access to a shared library has ended.',
 disconnected:'A user disconnected from your shared library.',
 bookAdded:'A list shared with you has new books.',
 requiredUpdate:'A required app update is available.',
 readingGoal:'You reached a reading goal milestone!',
 collectionGoal:'You reached a physical collection goal milestone!',
  borrowedDue:'A borrowed book is due today. Open your library to see it.',
  wishlistMatch:'A book on your wishlist is available in a connected library.',
  loanRequest: 'A connected reader requested to borrow a book.',
  loanChanged: 'A borrowing or lending request has been updated.',
  loanDue: 'A connected-library loan is due today.',
  loanOverdue: 'A connected-library loan is overdue.'
};
async function sendOptionalAlert(id,incoming){
 if(!/^library-alert-[0-9a-f]{64}$/.test(id))return;
 const job=db.doc('adminEmailIssues/'+id);
 const current=(await job.get()).data();
 if(current?.type!=='libraryAlert'||current.status!=='pending'||current.attempt!==incoming.attempt||
    typeof current.uid!=='string'||!current.uid||current.uid.includes('/')||!Object.hasOwn(accountAlertText,current.kind))return;
 const {uid,kind,attempt,createdAt}=current;
 const finish=async status=>db.runTransaction(async tx=>{
  const state=(await tx.get(job)).data();
  if(state?.status!=='pending'||state.attempt!==attempt)return;
  const {nextAttempt,...record}=state;
  tx.set(job,{...record,status,updatedAt:FieldValue.serverTimestamp()});
 });
 if(!Number.isFinite(createdAt)||Date.now()-createdAt>=86400000)return finish('expired');
 const [grant,prefs,user]=await Promise.all([db.doc('approvedUsers/'+uid).get(),
  db.doc('users/'+uid+'/preferences/notifications').get(),getAuth().getUser(uid).catch(error=>{
   if(error.code==='auth/user-not-found')return null;
   throw error;
  })]);
 const preferenceKind=kind==='sharingChanged'?'revoked':kind;
 if(grant.data()?.enabled!==true||(prefs.data()?.['email_'+preferenceKind]!==true&&(kind!=='requiredUpdate'||prefs.data()?.['email_'+kind]===false))||!user||user.disabled||!user.email||!user.emailVerified)return finish('skipped');
 const count=current.count;
 const notice=['sharingChanged','revoked'].includes(kind)&&typeof current.sharingNotice==='string'?
  current.sharingNotice.replace(/[\x00-\x1f\x7f]/g,' ').slice(0,360):'';
 const body=notice?notice:kind==='bookAdded'&&Number.isSafeInteger(count)&&count>0?
  (count===1?'One book was added to a list shared with you.':count+' books were added to lists shared with you.'):accountAlertText[kind];
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',signal:AbortSignal.timeout(12000),
  headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-'+id},
  body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:[user.email],
   subject:accountAlertText[kind],text:body+'\n\nOpen your library: '+APP_URL+'\n\nChoose your alerts in Manage → Account & Updates → Notifications.'})
 });
 if(response.ok){
  if(typeof (await response.json()).id==='string')return finish('accepted');
  return;
 }
 // An ambiguous or temporary result stays pending. The scheduled retry reuses the provider key.
 if(response.status<500&&![408,409,429].includes(response.status))return finish('rejected');
}
async function sendBetaApproval(id,incoming){
 if(!/^beta-approval-[0-9a-f]{64}$/.test(id))return;
 const job=db.doc('adminEmailIssues/'+id),current=(await job.get()).data();
 if(current?.type!=='betaApproval'||current.status!=='pending'||current.attempt!==incoming.attempt||current.approvedBy!=='8VwXmPywiwNV4Gnun34s3yBMP6U2'||typeof current.email!=='string'||current.email.length>254||!/^\S+@\S+\.\S+$/.test(current.email)||current.email.includes('/'))return;
 const email=current.email,finish=async status=>db.runTransaction(async tx=>{const row=(await tx.get(job)).data();if(row?.status==='pending'&&row.attempt===current.attempt){const {nextAttempt,...record}=row;tx.set(job,{...record,status,updatedAt:FieldValue.serverTimestamp()})}});
 if(!Number.isFinite(current.createdAt)||Date.now()-current.createdAt>=86400000)return finish('expired');
 const [roster,user,config]=await Promise.all([db.doc('betaTesterRoster/'+email).get(),getAuth().getUserByEmail(email).catch(e=>{if(e.code==='auth/user-not-found')return null;throw e}),db.doc('appConfig/registration').get()]);
 const member=user?(await db.doc('approvedUsers/'+user.uid).get()).data():null;
 const preapproved=roster.data()?.status==='approved'&&roster.data()?.approvedBy===current.approvedBy&&roster.data()?.email===email;
 if(config.data()?.mode==='closed'||member?.enabled===false||user?.disabled||!(member?.enabled===true&&user?.emailVerified||preapproved))return finish('skipped');
 const day=approvalDay(),quota=mailBudget('betaApproval',day),reservation=db.doc('betaApprovalEmailReservations/'+id);
 const allowed=await db.runTransaction(async tx=>{const [old,q]=await Promise.all([tx.get(reservation),tx.get(quota)]);if(old.exists)return true;if((q.data()?.count||0)>=MAIL_CAPS.betaApproval)return false;tx.set(quota,{count:FieldValue.increment(1),day},{merge:true});tx.set(reservation,{createdAt:FieldValue.serverTimestamp()});return true});
 if(!allowed){console.warn('Beta approval blocked by daily cap',{day,cap:MAIL_CAPS.betaApproval});return finish('limited');}
 const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-'+id},body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:[email],subject:'You’re approved for The Thousandth Chapter beta!',text:'Your access to The Thousandth Chapter beta is approved. Sign in or create an account using this email address, and verify it if needed.\n\nOpen your library: '+APP_URL+'\n\nIf you have not installed the mobile beta, follow the current enrollment steps for your device below. Store testing access and app account approval are separate. Wait for the organizer to arrange store access if needed.\n\n'+instructions(['ios','android'])+'\n\nFinish and save scans and edits before updating. For help, email support@thethousandthchapter.com.'})});
 if(response.ok){if(typeof(await response.json()).id==='string')return finish('accepted');return}
 if(response.status<500&&![408,409,429].includes(response.status))return finish('rejected');
}
exports.notifyAdminIssue=onDocumentWritten({...eventOptions,document:'adminEmailIssues/{issue}'},async event=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const before=event.data?.before.data(),after=event.data?.after.data();
  if(after?.type==='betaApproval'&&after.status==='pending'&&before?.attempt!==after.attempt)return sendBetaApproval(event.params.issue,after);
  if(after?.type==='libraryAlert'&&after.status==='pending'&&before?.attempt!==after.attempt)
    return sendOptionalAlert(event.params.issue,after);
  if(!before&&after&&['provider','backend'].includes(after.kind))await adminAlert(after.kind,event.params.issue);
});
exports.notifyAdminEmailLimit=onDocumentWritten({...eventOptions,document:'invitationEmailLimits/{id}'},async event=>{
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
  const match=/^(?:(reset|verify|status|betaApproval|feedback|connection)-)?global-\d{4}-\d{2}-\d{2}$/.exec(event.params.id);
  if(!match)return;
  const cap=match[1]==='connection'?10:MAIL_CAPS[match[1]||'invitation'];
  const before=event.data?.before.data(),after=event.data?.after.data();
  if((before?.count||0)<cap&&(after?.count||0)>=cap){
    const category=match[1]||'invitation';
    await adminAlert('limit',event.params.id,limitNotice(category,event.params.id.slice(-10),after.count,cap));
  }
});

// User-initiated feedback, delivered only to the private developer mailbox.
// No arbitrary recipient or sender; server-only records distinguish acceptance from delivery.
const FEEDBACK_CATEGORIES={bug:'Bug report',feature:'Feature request',comment:'Comment',general:'General feedback'};
exports.submitFeedback=onCall({region:'us-central1',secrets:[apiKey],maxInstances:2,timeoutSeconds:30},async request=>{
  await guardMaintenance(request,db,HttpsError);
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev') reject('failed-precondition','Development project only.');
  const auth=request.auth,data=request.data||{};
  if(!auth||auth.token.email_verified!==true||typeof auth.token.email!=='string') reject('permission-denied','Sign in with a verified account.');
  const category=data.category,message=typeof data.message==='string'?data.message.trim():'',requestId=data.requestId;
  if(!Object.hasOwn(FEEDBACK_CATEGORIES,category)||message.length<10||message.length>3000||typeof requestId!=='string'||!/^[a-zA-Z0-9-]{12,80}$/.test(requestId)) reject('invalid-argument','Choose a category and enter 10–3000 characters.');
  const version=typeof data.version==='string'&&/^\d+\.\d+\.\d+$/.test(data.version)?data.version:'Unknown';
  const platform=['android-play','android-dev','ios','web'].includes(data.platform)?data.platform:'Unknown';
  const day=new Date().toISOString().slice(0,10),id=hash(auth.uid+'|'+requestId),record=db.doc('feedbackSubmissions/'+id);
  const approval=db.doc('approvedUsers/'+auth.uid),global=mailBudget('feedback',day),daily=db.doc('feedbackLimits/global-'+day),userDaily=db.doc('feedbackLimits/user-'+hash(auth.uid)+'-'+day);
  const reservation=await db.runTransaction(async tx=>{
    const [a,r,g,d,u]=await Promise.all([approval,record,global,daily,userDaily].map(x=>tx.get(x)));
    if(a.data()?.enabled!==true)reject('permission-denied','This account cannot send feedback.');
    if(r.data())return {existing:true,status:r.data().status};
    if((g.data()?.count||0)>=MAIL_CAPS.feedback||(d.data()?.count||0)>=20||(u.data()?.count||0)>=3)reject('resource-exhausted','Feedback limit reached. Please try again tomorrow.');
    for(const ref of [global,daily,userDaily])tx.set(ref,{count:FieldValue.increment(1),day},{merge:true});
    tx.set(record,{uid:auth.uid,email:auth.token.email,category,message,version,platform,status:'sending',createdAt:FieldValue.serverTimestamp()});
    return {existing:false};
  });
  if(reservation.existing)return {status:reservation.status==='sent'?'sent':'saved'};
  const label=FEEDBACK_CATEGORIES[category];
  let state='saved',providerId='';
  try{
    const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-feedback-'+id},body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:['admin@thethousandthchapter.com'],reply_to:auth.token.email,subject:'[App feedback] '+label+' — The Thousandth Chapter',text:'Category: '+label+'\nSubmitted by: '+auth.token.email+'\nApp version: '+version+'\nPlatform: '+platform+'\n\n'+message}),signal:AbortSignal.timeout(12000)});
    if(res.ok){const result=await res.json();if(typeof result.id==='string'){state='sent';providerId=result.id}}
  }catch{}
  await record.set({status:state,providerId,updatedAt:FieldValue.serverTimestamp()},{merge:true});
  if(state!=='sent')await recordAdminIssue('provider');
  return {status:state};
});

// Private user-to-user library connections. The server projects read-only book
// metadata; no cross-account access to raw Firestore library documents.
exports.libraryConnections=onCall({region:'us-central1',secrets:[apiKey],maxInstances:3,timeoutSeconds:45},async request=>{
  await guardMaintenance(request,db,HttpsError);
 const {connectionHandler}=require('./connections');
 const {Filter,FieldPath}=require('firebase-admin/firestore');
 const recipientAccount=async email=>{try{const user=await getAuth().getUserByEmail(email);return !user.disabled&&user.emailVerified&&user.email?.toLowerCase()===email?user.uid:null}catch(e){if(e.code==='auth/user-not-found')return null;throw e}};
 const notify=async ({email,ownerEmail,attempt,recipientUid})=>{
  // Recheck recipient identity even for older pending invitations.
  const current=await recipientAccount(email);
  if(!current||(recipientUid&&current!==recipientUid)||(await db.doc('approvedUsers/'+current).get()).data()?.enabled!==true)return 'failed';
  if((await db.doc('users/'+current+'/preferences/notifications').get()).data()?.email_invitation!==true)return 'skipped';
  const link='https://thousandth-chapter-dev.web.app/?section=sharing';
  const text='A member of The Thousandth Chapter ('+ownerEmail+') has invited you to connect with their library. Sign in with the account that received this email, open More → Sharing, and accept or decline the invitation. No library can be viewed from this email alone. The invitation expires after seven days. '+link+'\nIf you were not expecting this, you can ignore it.';
  try{const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-connection-'+attempt},body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:[email],subject:'You have a library connection invitation — The Thousandth Chapter',text}),signal:AbortSignal.timeout(12000)});if(res.ok&&typeof (await res.json()).id==='string')return 'sent';return res.status>=500?'sending':'failed'}catch{return 'sending'}
 };
 return connectionHandler({db,Filter,FieldPath,HttpsError,project:()=>process.env.GCLOUD_PROJECT,notify,recipientAccount,readSubscriptionAccess})(request);
});

// Account access comes from a private record written by store verification.
const { subscriptionAccessReader } = require('./subscription-access');
const readSubscriptionAccess = subscriptionAccessReader(db);
const scans = require('./free-scan-usage').freeScanUsage({ db, readAccess: readSubscriptionAccess, reject });

const communityCatalog=require('./community-catalog').service({
 ownerUid:require('./beta-owner').OWNER_UID,accountFor:uid=>getAuth().getUser(uid),
 readAccess:scans.access,documentId:()=>FieldPath.documentId(),
 db,HttpsError,project:()=>process.env.GCLOUD_PROJECT,
 ownerCheck:request=>requireOwner(request,{auth:getAuth(),db,fail:reject})
});
exports.ttcCatalogLookup=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:20},guarded(communityCatalog.lookup));
exports.ttcCatalogPropose=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:20},guarded(communityCatalog.proposeOwnBook));
exports.ttcCatalogReview=onCall({region:'us-central1',maxInstances:1,timeoutSeconds:35},request=>communityCatalog.review(privateAdmin(request,'ttcCatalogReview')));

const {requireLiveIdentity,requireApprovedSession,requireApprovedRecord}=require('./live-session');
const {recordActivity}=require('./member-activity');
const {memberEmail}=require('./admin-member-email');
exports.adminTesterEmail=onCall({region:'us-central1',secrets:[apiKey],maxInstances:2,timeoutSeconds:30},async request=>{
 request=privateAdmin(request,'adminTesterEmail');
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')reject('failed-precondition','Development project only.');
 return memberEmail(request,{auth:getAuth(),db,requireOwner,reject,deliver:async({email,subject,text,id})=>{
  const res=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+apiKey.value(),'Content-Type':'application/json','Idempotency-Key':'ttc-member-'+id},body:JSON.stringify({from:'The Thousandth Chapter <notifications@thethousandthchapter.com>',to:[email],subject,text})});
  if(res.ok)return typeof(await res.json()).id==='string'?'accepted':'unknown';
  return res.status<500&&![408,409,429].includes(res.status)?'rejected':'unknown';
 }});
});

exports.reportBetaAppActivity=onCall({region:'us-central1',maxInstances:2,timeoutSeconds:15},guarded(async request=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')reject('failed-precondition','Development project only.');
 return recordActivity(request,{auth:getAuth(),db,reject,requireApprovedRecord});
}));
const liveSession=request=>requireApprovedSession(request,{auth:getAuth(),db,reject});
exports.getSubscriptionAccess = onCall({ region: 'us-central1' }, guarded(async request=>{
 const {grant}=await requireApprovedRecord(request,{auth:getAuth(),db,reject});
 // Read the approval revision before the entitlement. A concurrent change
 // either appears in the verified result or triggers the listener afterward.
 const raw=grant.data()?.accessRevisionV1;
 const accessRevisionV1=typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)?raw:null;
 return {...await scans.access(request),sessionVerified:1,accessSignalV1:1,accessRevisionV1};
}));
exports.claimFreeIsbnScan = onCall({ region: 'us-central1' }, guarded(async request=>{
 // scans.claim already validates the approval in its transaction.
 await requireLiveIdentity(request,{auth:getAuth(),reject});
 return scans.claim(request);
}));

exports.getExpiredLibraryPage = onCall({region:'us-central1', maxInstances:3, timeoutSeconds:60},
  guarded(require('./expired-library').expiredLibrary({db, FieldPath, readAccess:readSubscriptionAccess, reject})));

