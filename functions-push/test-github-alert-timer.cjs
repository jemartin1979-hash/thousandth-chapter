'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {githubTimerVerifier, githubAlertTimer} = require('./github-alert-timer');
const repository = 'jemartin1979-hash/thousandth-chapter';
const ref = 'refs/heads/main';
const claims = {
  iss:'https://token.actions.githubusercontent.com',
  aud:'https://us-central1-thousandth-chapter-dev.cloudfunctions.net/githubLibraryAlertTimer',
  repository, repository_id:'1482301396', repository_owner_id:'363984871',
  ref, ref_type:'branch', workflow_ref:repository+'/.github/workflows/library-alert-timer.yml@'+ref,
  sub:'repo:jemartin1979-hash@363984871/thousandth-chapter@1482301396:ref:'+ref,
  event_name:'schedule'
};

test('accepts the exact signed scheduled or dispatched workflow on main',async () => {
  const {generateKeyPair, SignJWT, createLocalJWKSet, exportJWK} = await import('jose');
  const key = await generateKeyPair('RS256'), second = await generateKeyPair('RS256');
  const pub = await exportJWK(key.publicKey);
  const authenticate = await githubTimerVerifier(createLocalJWKSet({keys:[{...pub,kid:'test',alg:'RS256'}]}));
  const time = Math.floor(Date.now()/1000);
  const sign = (overrides={}, signer=key.privateKey) => new SignJWT({...claims, iat:time, nbf:time-1, exp:time+300, ...overrides})
    .setProtectedHeader({alg:'RS256',kid:'test'}).sign(signer);
  assert.equal(await authenticate(await sign()), time);
  assert.equal(await authenticate(await sign({sub:'repo:'+repository+':ref:'+ref,event_name:'workflow_dispatch'})), time);
  for(const [file,branch,channel] of [['android-play','play','androidPlay'],['deploy-dev-web','play','web'],['ios-testflight','ios-testflight','ios']]){
    const ref='refs/heads/'+branch+'-v1.23.3';
    const release={ref,sub:'repo:'+repository+':ref:'+ref,workflow_ref:repository+'/.github/workflows/'+file+'.yml@'+ref,event_name:'push'};
    assert.deepEqual(await authenticate(await sign(release)),{channel,version:'1.23.3',issuedAt:time*1000});
    for(const bad of [{ref:'refs/heads/main'},{event_name:'pull_request'},{workflow_ref:claims.workflow_ref},{repository_id:'999'},{sub:claims.sub}])
      await assert.rejects(authenticate(await sign({...release,...bad})));
  }
  const backend='refs/heads/backend-release';
  const cleanup={ref:backend,sub:'repo:'+repository+':ref:'+backend,event_name:'push',
   workflow_ref:repository+'/.github/workflows/firebase-functions.yml@'+backend};
  assert.deepEqual(await authenticate(await sign(cleanup)),{cleanup:true});
  for(const bad of [{ref},{sub:claims.sub},{event_name:'pull_request'},{repository_id:'999'},{workflow_ref:claims.workflow_ref},{job_workflow_ref:'other'}])
    await assert.rejects(authenticate(await sign({...cleanup,...bad})));
  const badClaims = [
    {iss:'https://example.net'},{aud:'unrelated'},{aud:[claims.aud,'another-service']},{sub:'arbitrary'},
    {repository:'somebody-else/thousandth-chapter'},{repository_id:'1234'},{repository_owner_id:'1234'},
    {ref:'refs/heads/feature'},{ref_type:'tag'},{workflow_ref:repository+'/.github/workflows/other.yml@'+ref},
    {job_workflow_ref:'fork/other/.github/workflows/file.yml@'+ref},{event_name:'pull_request_target'},
    {exp:time-10},{iat:time-310},{nbf:time+60}
  ];
  for (const override of badClaims) await assert.rejects(authenticate(await sign(override)),undefined,JSON.stringify(override));
  await assert.rejects(authenticate(await sign({},second.privateKey)));
  await assert.rejects(authenticate('invalid.unsigned.payload'));
});


test('authenticates before invoking the shared worker, returns status only, and retries unavailable JWKS',async () => {
  const calls=[];
  const worker = async(request,response) => {
    calls.push(request);
    return response.status(204).end();
  };
  async function result(auth, keyError) {
    const response={status(status){this.code=status;return this;},end(){return this.code;}};
    const authenticate = async token=>{
      if (keyError) throw keyError;
      if (token!=='valid') throw Error('Invalid');
    };
    return githubAlertTimer(worker, authenticate)({get:name=>name==='authorization'?auth:undefined},response);
  }
  assert.equal(await result(undefined),401);
  assert.equal(await result('Whatever valid'),401);
  assert.equal(await result('Bearer wrong'),401);
  assert.equal(await result('Bearer valid',Object.assign(Error(),{code:'ERR_JWKS_TIMEOUT'})),503);
  assert.equal(calls.length,0);
  assert.equal(await result('Bearer valid'),204);
  assert.equal(calls.length,1);
});

test('deployment can invoke only the fixed cleanup, with no parameters or alert fan-out',async()=>{
 let calls=0;
 const timer=githubAlertTimer(()=>assert.fail(),async()=>({cleanup:true}),()=>assert.fail(),async()=>{calls++});
 const response={status(code){this.code=code;return this},end(){return this.code}};
 const empty={method:'POST',get:key=>key==='authorization'?'Bearer signed':undefined,query:{}};
 for(const bad of [{method:'GET'},{query:{data:'x'}},{rawBody:Buffer.from('x')}]){
  assert.equal(await timer({...empty,...bad},response),400);
 }
 assert.equal(calls,0);
 assert.equal(await timer(empty,response),204);
 assert.equal(calls,1);
});
