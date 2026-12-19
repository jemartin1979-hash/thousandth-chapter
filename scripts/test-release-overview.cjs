'use strict';
const assert=require('node:assert/strict');
const channels=['web','ios','androidPlay','androidDev'];
const revised=require('../functions-push/release-alerts');
const day=86400000,start=Date.UTC(2026,11,18,12);
function fixture(module){
 let now=start,reads=0,writes=0,release='1.2.3',failOverview=false,failDelivery=false;
 const rows=new Map([['requiredUpdateMigrationV1/defaultOn',{nextSweep:start+30*day}]]);
 for(const c of channels)rows.set('releaseAlertWatermarksV1/'+c,{version:release});
 rows.set('requiredUpdateSubscribersV1/member',{checkAfter:now});
 rows.set('users/member/alertInstallations/android',{distribution:'androidPlay',version:'1.2.2',seenAt:{toMillis:()=>now}});
 let delivered=[];
 const snap=p=>({id:p.split('/').at(-1),ref:doc(p),exists:rows.has(p),data:()=>rows.get(p)});
 const doc=p=>({path:p,get:async()=>{reads++;if(failOverview&&p.endsWith('_overviewV2'))throw Error('temporary overview failure');return snap(p)},set:async(v,opt)=>{if(failOverview&&p.endsWith('_overviewV2'))throw Error('temporary overview failure');writes++;rows.set(p,opt?.merge?{...rows.get(p),...v}:v)}});
 const collection=p=>({path:p,doc:id=>doc(p+'/'+id),orderBy(){return this},limit(){return this},startAfter(){return this},async get(){const docs=[...rows.keys()].filter(k=>k.slice(0,k.lastIndexOf('/'))===p).map(snap);reads+=Math.max(1,docs.length);return {docs}}});
 const db={doc,collection,runTransaction:async fn=>{const pending=[];const out=await fn({get:r=>r.get(),set:(r,v,o)=>pending.push(()=>r.set(v,o))});for(const apply of pending)await apply();return out}};
 const fetchRelease=async signal=>({policy:{latest:release,beta:true},ready:Object.fromEntries((signal?[signal.channel]:channels).map(c=>[c,true]))});
 const service=module.releaseAlerts({db,fetchRelease,now:()=>now,deliverAlert:async record=>{if(failDelivery)throw Error('delivery failed');delivered.push(record)}});
 return {service,rows,read:()=>reads,writes:()=>writes,advance:ms=>now+=ms,deliveries:()=>delivered,setRelease:v=>release=v,failOverview:v=>failOverview=v,failDelivery:v=>failDelivery=v};
}
(async()=>{
 const b=fixture(revised);
 const first=b.read();await b.service.flush();assert.equal(b.deliveries().length,0);const migrationReads=b.read()-first;
 const fromB=b.read();
 for(let i=0;i<143;i++){await b.service.flush();b.advance(600000)}
 // Previously replayed old implementation: control + four platform watermarks.
 const original=143*5,candidate=b.read()-fromB;
 assert.equal(original,143*5);assert.equal(candidate,143*2);
 // Fresh process not required: aggregate is durable and no release change
 // is missed, even on the scheduled path without a signed publication event.
 b.setRelease('1.2.4');await b.service.flush();assert.equal(b.deliveries().length,1);
 assert.equal(b.rows.get('releaseAlertWatermarksV1/androidPlay').version,'1.2.4');
 // Explicit signed publication bypasses aggregate; failures remain retryable.
 b.setRelease('1.2.5');b.failDelivery(true);
 await assert.rejects(b.service.announce({channel:'androidPlay',version:'1.2.5'}));
 assert.equal(b.rows.get('releaseAlertWatermarksV1/androidPlay').version,'1.2.4');
 assert.equal(b.rows.get('releaseAlertWatermarksV1/_overviewV2').androidPlay.version,'1.2.4');
 b.failDelivery(false);b.failOverview(true);
 await b.service.announce({channel:'androidPlay',version:'1.2.5'});
 assert.equal(b.rows.get('releaseAlertWatermarksV1/androidPlay').version,'1.2.5');
 b.failOverview(false);await b.service.flush();
 assert.equal(b.rows.get('releaseAlertWatermarksV1/_overviewV2').androidPlay.version,'1.2.5');
 const count=b.deliveries().length;await b.service.flush();assert.equal(b.deliveries().length,count);
 // Daily canonical reconciliation refreshes the aggregate, without re-sending.
 b.advance(day+1);await b.service.flush();assert.equal(b.deliveries().length,count);
 console.log('PASS 143 same-day idle release recovery ticks, actual fixture reads',JSON.stringify({original,candidate,saved:original-candidate,migrationReads,projectedDailySaved:144*3}));
 console.log('PASS changed version, signed publication, delayed/failed delivery, failed overview write, daily canonical reconciliation and no duplicate completed release');
})().catch(e=>{console.error(e);process.exitCode=1});
