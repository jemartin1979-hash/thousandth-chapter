const assert=require('node:assert/strict');
const {report}=require('./provider-stats');
(async()=>{
 let calls=0;
 const read=async url=>{
  calls++;
  assert(!url.includes('firestore'));
  return {ok:true,json:async()=>calls===1?{access_token:'test'}:{entries:[{jsonPayload:{searches:4,exact:2,fallback:1,sources:{open:[4,3,2,0]}}}],nextPageToken:calls===2?'second':undefined}}
 };
 const result=await report(Date.now(),read);
 assert.equal(result.searches,8);assert.equal(result.exact,4);assert.equal(result.fallback,2);
 assert.deepEqual(result.sources.open,[8,6,4,0]);
 assert.equal(result.google.state,'Disabled');
 assert((await report(Date.now(),async()=>{throw Error()})).unavailable);
 console.log('PASS log stats aggregation, pagination, unavailable and disabled states');
})().catch(e=>{console.error(e);process.exitCode=1});