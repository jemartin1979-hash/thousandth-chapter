const assert = require('node:assert/strict');
const {eligibleChannels, availableRelease} = require('../functions-push/release-alerts');
const now = Date.now();
const policy = {latest:'1.15.0', beta:true, minimumSupported:{ios:'1.12.4',web:'1.10.0'}};
const seenAt = {toMillis:()=>now};
const rows = [
  {version:'1.14.2',distribution:'web',seenAt}, {version:'1.14.1',distribution:'web',seenAt},
  {version:'1.15.0',distribution:'androidPlay',seenAt}, {version:'1.10.0',distribution:'ios',seenAt},
  {version:'1.1.0',distribution:'androidDev',seenAt:{toMillis:()=>0}}
];
const eligible = ready => eligibleChannels(rows,{policy, ready},now);
assert.deepEqual(eligible({web:true, androidPlay:true}), ['web']);
assert.deepEqual(eligible({web:true,ios:true,androidDev:true}), ['web','ios']);
policy.beta=false;
assert.deepEqual(eligible({web:true,ios:true}),['ios']);
(async()=>{
  const release = await availableRelease(async url => {
    if(url.endsWith('update-policy.json')) return {ok:true,json:async()=>policy};
    if(url.endsWith('sw.js')) return {ok:true,text:async()=>"const CACHE='thousandth-chapter-v1.15.0';"};
    if(url.includes('/testflight-ready')) return {ok:true,json:async()=>({ref:'refs/tags/testflight-ready-v1.15.0'})};
    return {ok:false,status:404};
  });
  assert.deepEqual(release.ready, {web:true,ios:true});
  console.log('PASS: required releases match installed versions, policy and actual delivery channels.');
})().catch(e=>{console.error(e);process.exitCode=1;});
