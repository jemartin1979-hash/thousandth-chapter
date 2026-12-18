'use strict';
// The rollout lease uses the existing maintenance revision to avoid overwriting
// an owner's independent lockout change. No production execution in fixtures.
const assert=(c,m)=>{if(!c)throw Error(m)};
const {policy}=require('../functions-push/maintenance');
const location=db=>db.doc('appConfig/maintenance');
const ready=db=>db.doc('appConfig/loanGuardsV1');
function activeReleaseContext(projectId,runId){
 assert(projectId==='thousandth-chapter-dev'&&!process.env.FIRESTORE_EMULATOR_HOST&&process.env.GCLOUD_PROJECT===projectId,'Production project mismatch.');
 assert(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REF==='refs/heads/backend-release'&&process.env.GITHUB_WORKFLOW_REF==='jemartin1979-hash/thousandth-chapter/.github/workflows/firebase-functions.yml@refs/heads/backend-release'&&process.env.GITHUB_RUN_ID===runId&&process.env.TTC_PHASE3_LIVE_RECONCILE==='verified','Reviewed exact rollout context required.');
}
async function acquire(db,timestamp){
 return db.runTransaction(async tx=>{
  const [current,guard]=await Promise.all([tx.get(location(db)),tx.get(ready(db))]);
  const prior=policy(current.data());
  assert(!prior.enabled,'Maintenance already active; do not replace owner policy.');
  assert(guard.data()?.ready!==true,'Reservation readiness is already enabled; review rather than replay.');
  const revision=prior.revision+1;
  tx.set(location(db),{enabled:true,message:'The Thousandth Chapter is undergoing brief database maintenance. Please try again shortly.',revision,updatedAt:timestamp()});
  return {version:1,revision,priorMessage:prior.message};
 });
}
async function release(db,lease,timestamp,{readyVerified=false,rollbackVerified=false}={}){
 assert(lease?.version===1&&Number.isSafeInteger(lease.revision)&&lease.revision>0&&typeof lease.priorMessage==='string','Invalid maintenance lease.');
 assert(readyVerified===true||rollbackVerified===true,'No verified migration or rollback; keep maintenance on.');
 return db.runTransaction(async tx=>{
  const [current,guard]=await Promise.all([tx.get(location(db)),tx.get(ready(db))]);
  assert(current.data()?.enabled===true&&current.data()?.revision===lease.revision,'Maintenance changed; do not overwrite current owner settings.');
  assert((readyVerified===true&&guard.data()?.version===1&&guard.data()?.ready===true)||(rollbackVerified===true&&guard.data()?.ready!==true),'Readiness does not match release or rollback proof.');
  const next={enabled:false,message:lease.priorMessage,revision:lease.revision+1,updatedAt:timestamp()};
  tx.set(location(db),next);return {enabled:false,revision:next.revision};
 });
}
async function acquireLive(db,context,timestamp){activeReleaseContext(context.projectId,context.runId);return acquire(db,timestamp)}
async function releaseLive(db,context,lease,timestamp,proof){activeReleaseContext(context.projectId,context.runId);return release(db,lease,timestamp,proof)}
module.exports={acquireLive,releaseLive,activeReleaseContext,_fixture:{acquire,release}};
