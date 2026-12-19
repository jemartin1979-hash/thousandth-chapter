'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {AUDIENCE,makeVerifier,wrapCanary,runCanary}=require('./live-canary-wrapper');
const expected={sha:'a'.repeat(40),runId:'50400000000',attempt:'1'};
test('only pinned one-run backend workflow token with separate audience qualifies',async()=>{
 const {generateKeyPair,SignJWT,createLocalJWKSet,exportJWK}=await import('jose');
 const pair=await generateKeyPair('RS256'),pub=await exportJWK(pair.publicKey),verify=await makeVerifier(expected,createLocalJWKSet({keys:[{...pub,kid:'qa',alg:'RS256'}]}));
 const now=Math.floor(Date.now()/1000),ref='refs/heads/backend-release',repo='jemartin1979-hash/thousandth-chapter';
 const claims={iss:'https://token.actions.githubusercontent.com',aud:AUDIENCE,sub:'repo:'+repo+':ref:'+ref,iat:now,nbf:now-1,exp:now+300,repository:repo,repository_id:'1482301396',repository_owner_id:'363984871',ref,ref_type:'branch',event_name:'push',workflow_ref:repo+'/.github/workflows/firebase-functions.yml@'+ref,sha:expected.sha,run_id:expected.runId,run_attempt:expected.attempt};
 const sign=patch=>new SignJWT({...claims,...patch}).setProtectedHeader({alg:'RS256',kid:'qa'}).sign(pair.privateKey);
 assert.equal(await verify(await sign({})),true);
 for(const bad of [{run_id:'999'},{run_attempt:'2'},{sha:'b'.repeat(40)},{aud:AUDIENCE.replace('/build105-canary','')},{repository_id:'999'},{ref:'refs/heads/main'},{workflow_ref:repo+'/other.yml@'+ref},{job_workflow_ref:'other'},{event_name:'pull_request'},{exp:now-50}])await assert.rejects(verify(await sign(bad)));
});
test('regular timer untouched, no caller supplied account ID, only authenticated empty POST can run',async()=>{
 let regular=0,ran=0,cleaned=0;
 const handler=wrapCanary((req,res)=>{regular++;return res.status(204).end()},{getDb:()=>null,getAuth:()=>null,project:()=> 'thousandth-chapter-dev',expected,authenticate:async t=>t==='valid',run:async ({expected:e})=>{assert.equal(e,expected);ran++},cleanup:async ({expected:e})=>{assert.equal(e,expected);cleaned++}});
 const response={status(code){this.code=code;return this},end(){return this.code}};
 const request=(header='one-run',auth='Bearer valid',over={})=>({method:'POST',query:{},get:k=>k==='x-ttc-build105-canary'?header:k==='authorization'?auth:undefined,...over});
 assert.equal(await handler(request('normal'),response),204);assert.equal(regular,1);
 assert.equal(await handler(request('one-run','Bearer bad'),response),401);
 assert.equal(await handler(request('one-run','Bearer valid',{query:{uid:'someone'}}),response),400);
 assert.equal(await handler(request('one-run','Bearer valid',{rawBody:Buffer.from('x')}),response),400);
 assert.equal(ran,0);
 assert.equal(await handler(request(),response),204);assert.equal(ran,1);
 assert.equal(await handler(request('cleanup','Bearer bad'),response),401);
 assert.equal(await handler(request('cleanup','Bearer valid',{query:{uid:'someone'}}),response),400);
 assert.equal(cleaned,0);assert.equal(await handler(request('cleanup'),response),204);assert.equal(cleaned,1);
});
test('synthetic grant and revoke changes opaque revision, does not revive disabled account, cleans up',async()=>{
 const records=new Map();
 const approval=()=>[...records.entries()].find(([k])=>k.startsWith('approvedUsers/'));
 let revision=0;
 const emit=()=>{const item=approval();if(item?.[1].enabled===true)item[1].accessRevisionV1=(++revision).toString(16).padStart(64,'0')};
 const db={doc:p=>({get:async()=>({exists:records.has(p),data:()=>records.get(p)}),create:async d=>{assert(!records.has(p));records.set(p,{...d});if(p.startsWith('subscriptionEntitlements/'))emit()},update:async d=>{Object.assign(records.get(p),d);if(p.startsWith('subscriptionEntitlements/'))emit()},delete:async()=>{records.delete(p);if(p.startsWith('subscriptionEntitlements/'))emit()}})};
 const auth={getUser:async()=>{throw Object.assign(Error('No user'),{code:'auth/user-not-found'})}};
 await runCanary({db,auth,expected,sleep:async()=>{}});
 assert.equal(records.size,0);assert.equal(revision,2);
});
