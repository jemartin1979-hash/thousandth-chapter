const assert = require('node:assert/strict');
const {alertWorker} = require('../functions-push/run-alert-work');

async function test() {
  let stored = {}, now = 6000000, calls = 0, operation = async () => {}, sequence = 0;
  const ref = {};
  const db = {
    doc(path) { assert.equal(path, 'alertWorkerControlV1/dueJobs'); return ref; },
    runTransaction: async fn => fn({
      get: async document => { assert.equal(document, ref); return {data: () => stored}; },
      set(document, value) { assert.equal(document, ref); stored = {...value}; }
    })
  };
  const worker=alertWorker({db, project:()=>'thousandth-chapter-dev', now:()=>now, token:()=>String(++sequence),
    runJobs:async()=>{calls++; await operation();}});
  const invoke=async (extra={}) => {
    const response={set(){return this;},status(code){this.code=code;return this;},end(){return this.code;}};
    return worker({method:'POST',query:{},get:()=>'',...extra},response);
  };
  assert.equal(await invoke({method:'GET'}),405);
  assert.equal(await invoke({query:{recipient:'untrusted'}}),400);
  assert.equal(await invoke({rawBody:Buffer.from('{}')}),400);
  assert.equal(calls,0);
  assert.equal(await invoke(),204);
  assert.equal(await invoke(),204);
  assert.equal(calls,1);
  now += 600000;
  operation=async()=>{throw Error('temporary failure');};
  await assert.rejects(invoke(),/temporary failure/);
  assert.equal(stored.owner,undefined);
  let started, finish;
  const running = new Promise(r=>{started=r;});
  const blocker = new Promise(r=>{finish=r;});
  operation=async()=>{started();await blocker;};
  const pending=invoke();
  await running;
  assert.equal(await invoke(),503);
  now+=331000;
  operation=async()=>{};
  assert.equal(await invoke(),204);
  finish();
  assert.equal(await pending,204);
  assert.equal(await invoke(),204);
  assert.equal(calls,4);
  assert.deepEqual(stored,{completed:11});
}
test().then(()=>console.log('PASS: private timer request contract, coalescing, expired leases and failure recovery.'))
  .catch(e=>{console.error(e);process.exitCode=1;});
