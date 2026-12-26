const assert=require('node:assert/strict');
const {recordActivity}=require('../functions/member-activity');
const {requireApprovedRecord}=require('../functions/live-session');
const {betaService}=require('../functions-push/beta');
const {OWNER_UID}=require('../functions-push/beta-owner');
const reject=(code,msg)=>{throw Object.assign(Error(msg),{code})};
const account=uid=>({uid,email:uid===OWNER_UID?require('node:fs').readFileSync(require.resolve('../functions-push/beta-owner'),'utf8').match(/const OWNER_EMAIL = '([^']+)'/)[1]:uid+'@example.invalid',emailVerified:true,tokensValidAfterTime:new Date(0).toISOString()});
const auth={getUser:async uid=>account(uid),getUsers:async ids=>({users:ids.map(i=>account(i.uid))})};
const who=uid=>({uid,token:{email:account(uid).email,email_verified:true,auth_time:100}});
let clock=1000,rows=new Map(),queries=0;
const db={doc:path=>({path,get:async()=>({data:()=>({enabled:path!=='approvedUsers/blocked'})})}),
 runTransaction:async f=>f({get:async r=>({data:()=>rows.get(r.path)}),set:(r,x)=>rows.set(r.path,x)}),
 collection:name=>({orderBy:(k,d)=>({limit:n=>({get:async()=>{
   assert.deepEqual([name,k,d,n],['libraryDownloadReportsV1','received','desc',25]);queries++;
   return {docs:[...rows].map(([key,value])=>({id:key.split('/')[1],data:()=>value}))};
 }})})})};
const data={reason:'noCache',platform:'ios',build:'128',priorBuild:'127',version:'1.25.22',durationMs:800,pages:3,books:635,requests:3,complete:true};
const post=(uid,extras={})=>recordActivity({auth:who(uid),data:{download:{...data,...extras}}},{db,auth,requireApprovedRecord,reject,now:()=>clock});
const report=uid=>betaService({auth,db,fail:reject})({auth:who(uid),data:{action:'libraryDownloads'}});
(async()=>{
 await assert.rejects(post('blocked'),{code:'permission-denied'});
 await assert.rejects(post('reader',{uid:'someone'}),{code:'invalid-argument'});
 await assert.rejects(post('reader',{pages:1}),{code:'invalid-argument'});
 await assert.rejects(report('reader'),{code:'permission-denied'});assert.equal(queries,0);
 assert.deepEqual(await report(OWNER_UID),{events:[]});
 for(let i=0;i<22;i++){clock+=61000;await post('reader')}
 for(let i=0;i<9;i++)await post('reader');
 await assert.rejects(post('reader'),{code:'resource-exhausted'});
 clock++;await post('second',{complete:false});
 const result=await report(OWNER_UID);
 assert.equal(result.events.length,21);assert.equal(result.events[0].account,account('second').email);
 assert.equal(result.events[0].complete,false);
 assert.equal(rows.size,2);
 console.log('PASS report ownership, account binding, bounded history, rate limit and interrupted downloads');
})().catch(e=>{console.error(e);process.exitCode=1});
