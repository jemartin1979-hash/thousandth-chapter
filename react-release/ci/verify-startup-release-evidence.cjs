'use strict';
// Public publication must use actual, independently reviewed physical-device /
// browser evidence tied to the exact signed candidate artifacts. No signing,
// deployment, account changes, network polling, or recovery writes here.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const cached=['retained-online','retained-offline','retained-stalled-network','retained-large-mixed-covers','warm-resume'];
const other=['fresh-or-no-safe-cache','corrupt-cache-recovery','account-switch-or-revoked'];
const platformsAllowed=['android','ios','web'];
const classes={android:['android-phone','android-constrained'],ios:['iphone','ipad'],web:['browser']};
const isText=v=>typeof v==='string'&&v.trim().length>=3&&!/^(todo|tbd|pending|skipped|not run|n\/a)$/i.test(v.trim());
const sha=/^[a-f0-9]{40}$/;
const digest=/^sha256:[a-f0-9]{64}$/;
function verify(e,expected){
 assert(sha.test(expected.candidateSha),'Exact candidate SHA required');
 assert(Number.isSafeInteger(expected.stageRunId)&&expected.stageRunId>0,'Exact signed-stage run required');
 assert(isText(expected.previousRelease),'Previous live release identity required');
 assert(Array.isArray(expected.platforms)&&expected.platforms.length&&new Set(expected.platforms).size===expected.platforms.length&&expected.platforms.every(p=>platformsAllowed.includes(p)),'Explicit affected platforms required');
 assert(e&&e.schema===1&&e.scope==='public'&&e.candidateSha===expected.candidateSha&&e.stageRunId===expected.stageRunId&&e.previousRelease===expected.previousRelease,'Evidence identity mismatch');
 assert(isText(e.reviewedBy)&&isText(e.reviewReference),'Independent review and evidence reference required');
 assert(Array.isArray(e.results),'Missing startup results');
 for(const platform of expected.platforms){
  const artifact=expected.artifacts?.[platform];
  assert(artifact&&Number.isSafeInteger(artifact.id)&&artifact.id>0&&isText(artifact.name)&&digest.test(artifact.digest),'Missing exact verified artifact '+platform);
  const rows=e.results.filter(r=>r&&r.platform===platform);
  for(const deviceClass of classes[platform]){
   for(const scenario of [...cached,...other]){
    const matches=rows.filter(r=>r.deviceClass===deviceClass&&r.scenario===scenario);
    assert.equal(matches.length,1,'Exactly one evidence row for '+platform+'/'+deviceClass+'/'+scenario);
    const r=matches[0],id=platform+'/'+deviceClass+'/'+scenario;
    assert(r.result==='PASS'&&r.artifactId===artifact.id&&r.artifactDigest===artifact.digest&&r.previousRelease===expected.previousRelease,'Failed, skipped or wrong artifact evidence '+id);
    assert(isText(r.device)&&isText(r.os)&&isText(r.evidenceReference),'Missing device or evidence '+id);
    assert(r.dataIntact===true&&r.noUnauthorizedAccess===true&&r.noAutomaticDataReset===true,'Data or access safety not verified '+id);
    assert(Array.isArray(r.launches)&&r.launches.length>=(cached.includes(scenario)?3:1),'Insufficient repeated launch measurements '+id);
    for(const l of r.launches){
     assert(Number.isFinite(l.splashMs)&&l.splashMs>=0&&l.splashMs<=2000,'Splash exceeds 2 seconds '+id);
     assert(Number.isFinite(l.usableMs)&&l.usableMs>=0&&l.usableMs<=2000,'Interactive app/recovery surface exceeds 2 seconds '+id);
     if(cached.includes(scenario)){
      assert(l.cachedLibraryVisible===true&&l.homeLibraryNavigation===true,'Cache-first navigation not verified '+id);
     }else{
      assert(l.safeSurface===true,'No safe response '+id);
      if(scenario==='corrupt-cache-recovery'||scenario==='fresh-or-no-safe-cache')assert(l.recoveryVerified===true&&Number.isFinite(l.recoveryMs)&&l.recoveryMs>=0&&l.recoveryMs<=10000,'Retry/error recovery missing or late '+id);
     }
    }
   }
  }
  assert.equal(rows.length,classes[platform].length*(cached.length+other.length),'Unexpected duplicate/extra results '+platform);
 }
 assert(e.results.every(r=>expected.platforms.includes(r?.platform)),'Evidence contains undeclared platform');
 return true;
}
module.exports={verify,cached,other,classes};
if(require.main===module){
 const [file,expectedFile]=process.argv.slice(2);
 if(!file||!expectedFile)throw Error('Usage: node verify-startup-release-evidence.cjs evidence.json exact-expected.json');
 verify(JSON.parse(fs.readFileSync(file,'utf8')),JSON.parse(fs.readFileSync(expectedFile,'utf8')));
 console.log('PASS reviewed exact-artifact startup, retained-data upgrades, offline responsiveness and non-destructive recovery evidence.');
}
