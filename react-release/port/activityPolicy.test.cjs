'use strict';
const assert=require('node:assert/strict');
const {verifiedPersonalWrite,activityRecheck,scheduledSharedVersion,SIX_HOURS,VERIFIED_RECHECK}=require('./activityPolicy');
const lifetime={sessionVerified:1,accessSignalV1:1,plan:'lifetime',paidThroughMs:null};
const options={verified:true,plan:lifetime,mode:'premium',emailVerified:true,purpose:'own-write'};
assert(verifiedPersonalWrite(options));
for(const patch of [{verified:false},{plan:{...lifetime,sessionVerified:0}},{mode:'locked'},{mode:'free'},{emailVerified:false},{purpose:'refresh'},{purpose:'denied'},{purpose:'startup'}])assert.equal(verifiedPersonalWrite({...options,...patch}),false);
const now=Date.UTC(2026,11,18),checks={active:true,synced:true,plan:lifetime,lastChecked:now,signalReady:true};
for(let h=0;h<=72;h++){
 assert.equal(activityRecheck({...checks,now:now+h*3600000}),false);
 assert.equal(activityRecheck({...checks,active:false,signalMismatch:true,now:now+h*3600000}),false);
}
assert(activityRecheck({...checks,signalMismatch:true,now}));
assert(activityRecheck({...checks,synced:false,now}));
assert(activityRecheck({...checks,plan:{...lifetime,plan:'monthly',paidThroughMs:now},now}));
assert(!activityRecheck({...checks,plan:{...lifetime,plan:'annual',paidThroughMs:now+1},now}));
assert(!activityRecheck({...checks,signalReady:false,now:now+VERIFIED_RECHECK-1}));
assert(activityRecheck({...checks,signalReady:false,now:now+VERIFIED_RECHECK}));
assert(activityRecheck({...checks,plan:{...lifetime,accessSignalV1:undefined},now:now+VERIFIED_RECHECK}));
const previous={checkedAt:now,version:['grant-a','head-1']},latest=['grant-a','head-2'];
assert.deepEqual(scheduledSharedVersion({previous,latest,cached:true,now:now+SIX_HOURS-1}),previous.version);
assert.deepEqual(scheduledSharedVersion({previous,latest,cached:true,now:now+SIX_HOURS}),latest);
assert.deepEqual(scheduledSharedVersion({previous,latest:['grant-b','head-2'],cached:true,now}),['grant-b','head-2']);
assert.deepEqual(scheduledSharedVersion({previous,latest,cached:true,urgent:true,now}),latest);
assert.deepEqual(scheduledSharedVersion({previous,latest,cached:false,now}),latest);
assert.equal(scheduledSharedVersion({previous,latest:null,cached:true,now}),null);
console.log('PASS verified personal save scope; initial/expired/denied access cannot bypass; lifetime signal mode 72h with zero routine checks; idle/old-server fallback; six-hour content versus grant epoch');

const {subscribeInteraction,publishInteraction}=require('./activityPolicy');
let hits=0,otherHits=0;const alice={uid:'a'},bob={uid:'b'},newAlice={uid:'a'};
const off=subscribeInteraction(alice,()=>hits++),offOther=subscribeInteraction(bob,()=>otherHits++);
publishInteraction(alice);publishInteraction(newAlice);publishInteraction(null);
assert.equal(hits,1);assert.equal(otherHits,0);off();publishInteraction(alice);assert.equal(hits,1);offOther();
console.log('PASS local interaction notifications cannot cross account objects and stop on unmount');
