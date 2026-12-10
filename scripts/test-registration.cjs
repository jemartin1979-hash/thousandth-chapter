const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('app.js', 'utf8');
function between(start, stop) {
  const index = source.indexOf(start);
  const end = source.indexOf(stop, index + start.length);
  assert.ok(index >= 0 && end > index, 'Missing app code for ' + start);
  return source.slice(index, end);
}

const verifiedUser = {uid: 'member', email: 'Reader@fictional-library.com', emailVerified: true};
const grantPath = 'approvedUsers/member';
async function enroll({mode = 'open', existing, rosterStatus, user = verifiedUser} = {}) {
  const writes = [];
  const sdk = {
    doc: (_, ...parts) => parts.join('/'), getApp: () => ({}),
    getDocFromServer: async path => {
      assert.equal(path, 'appConfig/registration');
      return {data: () => ({mode})};
    },
    serverTimestamp: () => 'SERVER_TIME',
    runTransaction: (_, callback) => callback({
      get: async path => {
        assert.equal(path, grantPath, 'Open registration should only look up the member’s own grant');
        return {exists: () => existing !== undefined, data: () => existing};
      },
      set: (path, value) => writes.push([path, {...value}])
    })
  };
  const firebaseModule = async () => ({
    getFunctions: () => ({}), httpsCallable: (_, name) => async data => {
      assert.equal(name, 'claimTesterApproval');
      assert.equal(data.requestAccess,true);
      return {data:{status:rosterStatus}};
    }
  });
  const context = vm.createContext({sdk, store: {}, user, firebaseModule});
  const code = between('const registrationModes=', 'function passwordFields(');
  const status = await vm.runInContext(code + '\nenrollAccount(user)', context);
  return {status, writes};
}

async function signupForm(mode, emailEnabled=true) {
  const email = {value: ''}, submit = {}, status = {}, verification = [];
  const form = {
    hidden: true,
    elements: {email, 0: email, newPassword: {value: 'fixture-password'}},
    querySelector: () => submit
  };
  const section = {isConnected: true, querySelector: selector => selector === 'form' ? form : status};
  const context = vm.createContext({
    document: {createElement: () => section}, $: () => ({append() {}}),
    readRegistration: async () => mode, invitationEmail: () => '',
    featureAvailable:()=>emailEnabled,featureUnavailableMessage:()=> 'Email/password sign-in is currently turned off.',
    bindFeatureAvailabilityView(){},requireFeatureAvailable:async()=>{if(!emailEnabled)throw Error('Email/password sign-in is currently turned off.')},
    passwordFields: () => '', bindPasswordFields: () => () => true,
    normalizedEmail: value => value.trim().toLowerCase(), auth: {}, enrollmentPending:false,
    sdk: {createUserWithEmailAndPassword: async (_, address) => {
      assert.equal(address, 'reader@fictional-library.com');
      return {user: verifiedUser};
    }},
    accountEmail: async action => verification.push(action),
    verificationScreen: user => assert.equal(user, verifiedUser)
  });
  vm.runInContext(between('function registrationControls()', 'function profilePhotoValid(') + '\nregistrationControls()', context);
  await new Promise(resolve => setImmediate(resolve));
  return {form, section, status, verification};
}

(async () => {
  assert.match(between('function loginScreen(', 'function cloudPanel('), /registrationControls\(\)/);
  const open = await signupForm('open');
  assert.match(open.section.innerHTML, />Create Account</);
  assert.doesNotMatch(open.section.innerHTML + open.status.textContent, /invited|invitation/i);
  assert.equal(open.form.hidden, false);
  open.form.elements.email.value = 'Reader@fictional-library.com';
  await open.form.onsubmit({preventDefault() {}});
  assert.deepEqual(open.verification, ['verify']);
  const blocked=await signupForm('open');blocked.form.elements.email.value='tester@example.com';await blocked.form.onsubmit({preventDefault(){}});assert.deepEqual(blocked.verification,[]);assert.match(blocked.status.textContent,/real email address/);
  assert.equal((await signupForm('closed')).form.hidden, true);
  const disabled=await signupForm('open',false);assert.equal(disabled.form.hidden,true);disabled.form.elements.email.value='reader@fictional-library.com';await disabled.form.onsubmit({preventDefault(){}});assert.deepEqual(disabled.verification,[]);assert.match(disabled.status.textContent,/turned off/);

  assert.deepEqual(await enroll(), {status: 'accepted', writes: [[grantPath, {
    enabled: true, email: 'reader@fictional-library.com', joinedAt: 'SERVER_TIME'
  }]]});
  assert.deepEqual(await enroll({existing: {enabled: true}}), {status: 'accepted', writes: []});
  assert.deepEqual(await enroll({user: {...verifiedUser, emailVerified: false}}), {status: 'verify', writes: []});
  assert.deepEqual(await enroll({mode: 'closed'}), {status: 'closed', writes: []});
  // A suspension can race the initial grant check and be visible only in the transaction.
  assert.deepEqual(await enroll({existing: {enabled: false}}), {status:'suspended', writes:[]});
  for (const status of ['accepted', 'unlisted', 'closed', 'suspended', 'verify', 'pending', 'declined']) {
    assert.deepEqual(await enroll({mode:'invite', rosterStatus:status}), {status, writes:[]});
  }
  const administration = between('function invitationPanel(', 'function isBetaOwner(');
  assert.doesNotMatch(administration, /sendInvitation|Send Beta Invitation|Resend Email/);
  assert.doesNotMatch(source, /Invited to join\?/i);
  console.log('PASS: direct signup, email verification, open self-enrollment, closed registration and suspension, no app-invite controls');
})().catch(error => { console.error(error); process.exitCode = 1; });
