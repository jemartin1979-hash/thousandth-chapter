'use strict';
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {adminGateway}=require('./admin-gateway');
const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
const {pushService}=require('./push');
initializeApp();
exports.invalidateSubscriptionAccess=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:60,retry:true,document:'subscriptionEntitlements/{uid}'},event=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
 return require('./access-revision').invalidateEntitlement(getFirestore(),event);
});
const maintenanceGuard=require('./maintenance').guarded;
const guarded=handler=>maintenanceGuard(getFirestore,HttpsError,handler);
const service=()=>pushService({db:getFirestore(),messaging:getMessaging(),HttpsError,project:()=>process.env.GCLOUD_PROJECT});
exports.nativePush=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:30},guarded(request=>service().callable(request)));
const sharedEvents=require('./shared-changes').sharedEvents({db:getFirestore,serverTimestamp:()=>FieldValue.serverTimestamp()});
const betaSync=(kind,event,readOwnerLinks)=>process.env.GCLOUD_PROJECT==='thousandth-chapter-dev'?sharedEvents[kind](event,readOwnerLinks):undefined;
exports.notifyLibraryConnectionPush=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:60,retry:true,document:'libraryConnectionsV1/{id}'},async event=>{await finishJobs([service().event(event),alertJobs(false,true).discovery.connectionEvent(event),betaSync('connection',event)])});
const {borrowedReminders} = require('./borrowed-reminders');
const {releaseAlerts} = require('./release-alerts');
const {milestoneService} = require('./milestones');
const {discoveryAlerts}=require('./discovery');
const {OWNER_UID}=require('./beta-owner');
exports.notifyLoanWork=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:120,retry:true,document:'libraryLoanWorkV1/{id}'},event=>finishJobs([lending().immediateEvent(event,service().deliverAlert),betaSync('loan',event)]));
exports.notifyNewTesterRequest=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:60,retry:true,document:'accessRequests/{id}'},async event=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev'||event.data?.after.data()?.ownerAlertPending!==true||event.data.before.data()?.ownerAlertPending===true)return;
 const ref=event.data.after.ref,current=(await ref.get()).data();
 if(current?.status!=='pending'||current.ownerAlertPending!==true)return;
 await service().deliverAlert({uid:OWNER_UID,kind:'testerRequest',eventId:'tester-request:'+event.params.id,allowEmail:false});
 await getFirestore().runTransaction(async tx=>{const latest=(await tx.get(ref)).data();if(latest?.status==='pending'&&latest.ownerAlertPending===true)tx.set(ref,{ownerAlertPending:false},{merge:true})});
});
async function flushTesterRequests(db,deliverAlert){
 const list=await db.collection('accessRequests').where('ownerAlertPending','==',true).limit(50).get();
 for(const item of list.docs){const current=(await item.ref.get()).data();if(current?.status==='pending'&&current.ownerAlertPending===true)await deliverAlert({uid:OWNER_UID,kind:'testerRequest',eventId:'tester-request:'+item.id,allowEmail:false});await item.ref.set({ownerAlertPending:false},{merge:true})}
}
function alertJobs(cacheDiscoveryDeltas=false,persistDiscoveryDeltas=false) {
 const alerts=service(), project=()=>process.env.GCLOUD_PROJECT;
 const common={db:getFirestore(), deliverAlert:alerts.deliverAlert, project};
 return {alerts,loans:borrowedReminders(common),releases:releaseAlerts(common),goals:milestoneService(common),discovery:discoveryAlerts({...common,cacheDeltas:cacheDiscoveryDeltas,persistDeltas:persistDiscoveryDeltas})};
}
async function finishJobs(tasks) {
 const results=await Promise.allSettled(tasks);
 const failed=results.find(result=>result.status==='rejected');
 if(failed)throw failed.reason;
}
const {retiredFieldsOnlyChange,migrate}=require('./retired-book-field');
const {matchingEvent,service:matchingService}=require('./private-book-matching');
const indexBookMatch=matchingEvent(getFirestore);
const recordBookChange=require('./book-changes').bookChangeRecorder({
 db:getFirestore,serverTimestamp:()=>FieldValue.serverTimestamp()
});
exports.notifySharedBookPush=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:120,retry:true,document:'users/{uid}/books/{bookId}'},async event=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
 if(await retiredFieldsOnlyChange(event,()=>FieldValue.delete()))return;
 // Enable only AFTER the invalidation-only revision has been verified and drained.
 const {alerts,loans,goals,discovery}=alertJobs(true,true);
 // One lazy read per event shared by independent handlers. Never retain
 // connection/permission snapshots across events or bypass their live checks.
 let ownerLinks;
 const readOwnerLinks=()=>ownerLinks??=getFirestore().collection('libraryConnectionsV1').where('ownerUid','==',event.params.uid).limit(200).get();
 await finishJobs([recordBookChange(event),indexBookMatch(event),alerts.bookEvent(event,readOwnerLinks),loans.bookEvent(event),goals.bookEvent(event),discovery.bookEvent(event,readOwnerLinks),betaSync('book',event,readOwnerLinks)]);
});
exports.trackLibraryAlertPreferences=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:120,retry:true,document:'users/{uid}/preferences/{preferenceId}'},async event=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return;
 const {goals,releases,discovery}=alertJobs(false,true);
 await finishJobs([goals.preferencesEvent(event),releases.preferencesEvent(event),discovery.preferenceEvent(event)]);
});
const {alertWorker}=require('./run-alert-work');
const processDueAlerts=alertWorker({
 db:getFirestore(),project:()=>process.env.GCLOUD_PROJECT,runJobs:async ()=>{
  const {alerts,loans,goals,releases,discovery}=alertJobs(false,true);
  await finishJobs([alerts.flushDigests(),alerts.retryAlertMail(),loans.flush(),goals.flush(),releases.flush(),discovery.flush(),flushTesterRequests(getFirestore(),alerts.deliverAlert),lending().flush(alerts.deliverAlert)]);
 }
});
const workerOptions={region:'us-central1',maxInstances:1,concurrency:1,timeoutSeconds:300};
exports.deliverSharedBookDigests=onRequest({...workerOptions,invoker:'private'},processDueAlerts);

const {profileConnections}=require('./connections');
const {lendingService}=require('./lending');
const {subscriptionAccessReader}=require('./subscription-access');
const readSubscriptionAccess=subscriptionAccessReader(getFirestore());
exports.getBookMatchStatus=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:30},guarded(async request=>{
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.');
 return matchingService({db:getFirestore(),auth:getAuth(),readAccess:readSubscriptionAccess,fail})(request);
}));

const lending=()=>lendingService({db:getFirestore(),HttpsError,project:()=>process.env.GCLOUD_PROJECT,documentId:()=>FieldPath.documentId(),readSubscriptionAccess});
exports.libraryProfileConnections=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:45},guarded(request=>typeof request.data?.action==='string'&&request.data.action.startsWith('loan')?lending().callable(request):profileConnections({db:getFirestore(),HttpsError,project:()=>process.env.GCLOUD_PROJECT,readSubscriptionAccess})(request)));

const {betaService} = require('./beta');
const {FieldPath,FieldValue} = require('firebase-admin/firestore');
exports.betaAdministration = onCall({region:'us-central1',maxInstances:2,timeoutSeconds:40},async request=>{
  const fail=(code,message)=>{throw new HttpsError(code,message)};
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev') fail('failed-precondition','Development project only.');
  const gated=adminGateway(request,'betaAdministration',fail,{publicFeature:true});
  return betaService({deleteField:()=>FieldValue.delete(),auth:getAuth(),db:getFirestore(),fail,timestamp:()=>FieldValue.serverTimestamp(),documentId:()=>FieldPath.documentId()})(gated);
});

// Identity Platform prerequisite: deploy/register this targeted blocking
// hook only after the project and production beta roster are verified.
const {beforeUserCreated}=require('firebase-functions/v2/identity');
const {enforceBetaAuthAdmission}=require('./beta-auth-admission');
exports.beforeBetaAuthAccountCreated=beforeUserCreated({region:'us-central1',maxInstances:5},async event=>{
  const fail=(code,message)=>{throw new HttpsError(code,message)};
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')return fail('failed-precondition','Account creation is unavailable.');
  return enforceBetaAuthAdmission(event,{db:getFirestore(),fail,report:result=>{
    // No email, raw credential, UID, token, or IP in logs; no Firestore writes.
    console.info('ttc.beta_auth_admission',{result});
  }});
});

const {claimTesterApproval} = require('./claim-tester');
exports.claimTesterApproval = onCall({region:'us-central1',maxInstances:3,timeoutSeconds:30},guarded(request=>{
  const fail=(code,message)=>{throw new HttpsError(code,message)};
  if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev') fail('failed-precondition','Development project only.');
  return claimTesterApproval(request,{auth:getAuth(),db:getFirestore(),fail,timestamp:()=>FieldValue.serverTimestamp()});
}));

const {githubAlertTimer}=require('./github-alert-timer');
exports.githubLibraryAlertTimer=onRequest({...workerOptions,invoker:'public'},githubAlertTimer(processDueAlerts,undefined,async event=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')throw Error('Wrong project');
 await alertJobs().releases.announce(event);
},async ()=>{
 if(process.env.GCLOUD_PROJECT!=='thousandth-chapter-dev')throw Error('Wrong project');
 await migrate(getFirestore(),FieldPath.documentId(),()=>FieldValue.delete());
}));

// Public switches only. No identifiers, parameters, account lookups or writes.
const readBookProviders=require('./provider-policy').reader(getFirestore());
exports.ttcBookProviders=onRequest({region:'us-central1',maxInstances:3,timeoutSeconds:8,cors:true},async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='GET'||Object.keys(req.query).length)return res.status(400).end();
 try{
  const body=await readBookProviders();
  if(require('./provider-stats').enabled()&&body.canFallback)return res.json({...body,flags:{...body.flags,googleFallback:true}});
  return res.json(body)
 }
 catch{return res.status(503).end()}
});
