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

const {deviceNeedsRelease,notificationRoute}=require('../functions-push/alert-channels');
assert.equal(deviceNeedsRelease({version:'1.22.7'},'1.22.8'),true);assert.equal(deviceNeedsRelease({version:'1.22.8'},'1.22.8'),false);assert.equal(deviceNeedsRelease({},'1.22.8'),false);assert.equal(deviceNeedsRelease({version:'1.23.0'},'1.22.8'),false);assert.deepEqual(notificationRoute({releaseVersion:'1.22.8'}),{releaseVersion:'1.22.8'});

const {releaseAlerts}=require('../functions-push/release-alerts');
const {alertDispatcher}=require('../functions-push/alert-channels');
async function releaseTests(){
 const store=new Map(),version='1.23.3';
 let active=0,waiting=true,fail=true;
 const sent=[];
 function snap(path){return {exists:store.has(path),id:path.split('/').at(-1),data:()=>store.get(path)}}
 const db={doc:path=>({path,get:async()=>snap(path)}),collection:path=>({
   orderBy(){return this},limit(){return this},where(){return this},
   async get(){if(path==='requiredUpdateSubscribersV1')active++;
    return {docs:[...store.keys()].filter(p=>p.slice(0,p.lastIndexOf('/'))===path).map(snap)}}
  }),runTransaction:async fn=>fn({get:r=>r.get(),set:(r,v)=>store.set(r.path,v),delete:r=>store.delete(r.path)})};
 store.set('approvedUsers/u',{enabled:true});
 store.set('requiredUpdateSubscribersV1/u',{checkAfter:now+3600000});
 for(const [id,distribution,v] of [['a','ios','1.23.1'],['b','ios','1.23.2'],['c','ios',version],['d','androidPlay','1.23.2'],['e','web','1.23.2']]){
  store.set('users/u/alertInstallations/'+id,{version:v,distribution,seenAt});
  if(id!=='e')store.set('pushDevicesV1/'+id,{uid:'u',id,version:v,distribution,platform:id==='d'?'android':'ios',expiresAt:now+100000});
 }
 const dispatch=alertDispatcher({db,now:()=>now,sendPush:async device=>{
  if(device.id==='a'&&fail){fail=false;throw Error('temporary outage')}
  sent.push(device.id);return true;
 }});
 const service=releaseAlerts({db,now:()=>now,deliverAlert:dispatch,fetchRelease:async({channel})=>({ready:{[channel]:channel!=='ios'||!waiting},policy:{latest:version,beta:true}})});
 const event=channel=>service.announce({channel,version,issuedAt:now});
 await assert.rejects(event('ios'));assert.equal(active,0);
 await event('web');assert.equal(sent.length,0);
 await event('androidPlay');assert.deepEqual(sent,['d']);
 waiting=false;
 await assert.rejects(event('ios'));assert.deepEqual(sent,['d','b']);
 await event('ios');assert.deepEqual(sent,['d','b','a']);
 const reads=active;await event('ios');assert.equal(active,reads);
 const mail=[...store.values()].filter(x=>x.type==='libraryAlert');
 assert.equal(mail.length,1);assert.equal(mail[0].createdAt,now);
 assert.equal(mail[0].triggeredAt,now);
 console.log('PASS delayed store approvals, no hour gate, updated devices, per-device retry, one cross-platform mail job and no subscriber scan on replay');
}
releaseTests().catch(e=>{console.error(e);process.exitCode=1});
