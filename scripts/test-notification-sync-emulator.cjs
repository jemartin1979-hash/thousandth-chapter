const assert = require('node:assert/strict');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const sdk = require('firebase/firestore');

const source = fs.readFileSync('app.js','utf8');
function between(first, last) {
  const a = source.indexOf(first), b = source.indexOf(last,a);
  assert.ok(a >= 0 && b > a, 'Missing app integration point '+first);
  return source.slice(a,b);
}
// Run production subscription, patch and local opt-in code with two independent
// authenticated SDK instances and independent device storage.
const mount = new Function('sdk','store','cloudUser','localStorage',[
  'const auth={currentUser:cloudUser},cloudReady=true,$=()=>null;',
  between('const pushCategories =','function addPushPreferenceControls('),
  between('const pushStorageKey=','function queuePush('),
  'watchPushPreferences();return {state:()=>pushPreferences,update:setPushPreference,close:stopPushPreferences,savePushLocal,pushLocal};'
].join('\n'));

function storage() {
  const values = new Map();
  return {getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k)};
}
async function waitFor(predicate, message) {
  const end=Date.now()+12000;
  while (!predicate()) {
    if (Date.now()>=end) throw Error('Timed out waiting for '+message);
    await new Promise(resolve=>setTimeout(resolve,30));
  }
}

(async()=>{
  const projectId='demo-ttc-sharing';
  const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.v1.10.1.rules','utf8')}});
  const uid='notification-sync-owner', other='notification-sync-other', sessions=[];
  const path=['users',uid,'preferences','notifications'];
  try {
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      await Promise.all([uid,other].map(id=>sdk.setDoc(sdk.doc(db,'approvedUsers',id),{enabled:true})));
      await sdk.deleteDoc(sdk.doc(db,...path));
    });
    function login(id) {return env.authenticatedContext(id,{email_verified:true,email:id+'@example.com'}).firestore()}
    const a=login(uid), b=login(uid), stranger=login(other);
    const one=mount(sdk,a,{uid},storage()), two=mount(sdk,b,{uid},storage());
    sessions.push(one,two);
    await waitFor(()=>sessions.every(s=>s.state().ready),'both subscription snapshots');
    assert.deepEqual(one.state().values,{});
    assert.deepEqual(two.state().values,{});
    one.savePushLocal({uid,token:'test-device-a'});
    assert.equal(two.pushLocal(),null);

    await one.update('invitation',false);
    await waitFor(()=>two.state().values.invitation===false,'first device edit on second device');
    await Promise.all([one.update('revoked',false),two.update('bookAdded',false)]);
    await waitFor(()=>sessions.every(s=>s.state().values.revoked===false && s.state().values.bookAdded===false),'concurrent edits on both devices');
    await two.update('invitation',true);
    await waitFor(()=>one.state().values.invitation===true,'second device edit on first device');
    const persisted=await sdk.getDocFromServer(sdk.doc(b,...path));
    assert.deepEqual(persisted.data(),{invitation:true,revoked:false,bookAdded:false});
    assert.deepEqual(one.pushLocal(),{uid,token:'test-device-a'});
    assert.equal(two.pushLocal(),null);
    await assertFails(sdk.getDocFromServer(sdk.doc(stranger,...path)));
    await assertFails(sdk.setDoc(sdk.doc(stranger,...path),{revoked:true},{merge:true}));
    console.log('PASS: independent authenticated clients sync edits in both directions, merge concurrent changes, retain device opt-in and deny cross-account reads/writes');
  } finally {
    sessions.forEach(s=>s.close());
    await env.cleanup();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
