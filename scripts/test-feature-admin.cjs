const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const source = app.slice(app.indexOf('function bindFeatureAvailabilityAdmin('), app.indexOf('function invitationPanel('));
const defaults = {emailPassword:true, google:true, apple:true, facebook:false, replacementLookup:false};
const clone = value => JSON.parse(JSON.stringify(value));
const submit = {preventDefault() {}};

function panel({flags = defaults, revision = 0, owner = true, request} = {}) {
  const user = {uid:owner ? 'owner' : 'reader', emailVerified:true};
  const fields = Object.fromEntries(Object.keys(defaults).map(key => [key, {checked:false, disabled:false}]));
  const save = {}, refresh = {}, status = {textContent:''};
  const controls = {'[type="submit"]':save, '[data-feature-refresh]':refresh, '[data-feature-status]':status};
  const form = {elements:fields, querySelector:selector => controls[selector]};
  const container = {isConnected:true, innerHTML:'', querySelector:selector => selector === '[data-feature-form]' ? form : null};
  let cache = {flags:clone(flags), revision}, allowed = true, adminBusy = false;
  const listeners = new Set(), calls = [], accepted = [];
  const context = vm.createContext({
    auth:{currentUser:user}, isBetaOwner:account => account?.uid === 'owner' && account.emailVerified === true,
    currentFeatureAvailability:() => clone(cache),
    acceptFeatureAvailability(data) {
      assert.deepEqual(Object.keys(data).sort(), ['flags','revision']);
      assert.deepEqual(Object.keys(data.flags).sort(), Object.keys(defaults).sort());
      assert.ok(Object.values(data.flags).every(value => typeof value === 'boolean'));
      assert.ok(Number.isSafeInteger(data.revision) && data.revision >= 0);
      if (data.revision >= cache.revision) cache = clone(data);
      accepted.push(clone(data));
      for (const listener of [...listeners]) listener(clone(cache));
      return clone(cache);
    },
    subscribeFeatureAvailability(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
  vm.runInContext(source, context);
  const send = async data => { calls.push(clone(data)); return request ? request(clone(data)) : data.action === 'getFeatureAvailability' ? clone(cache) : {flags:data.flags, revision:data.expectedRevision + 1}; };
  const controller = context.bindFeatureAvailabilityAdmin(container, {user, current:() => allowed, request:send, adminBusy:() => adminBusy});
  return {controller, container, form, fields, save, refresh, status, calls, accepted, context,
    cache:() => clone(cache), listeners,
    change(key, value) { fields[key].checked = value; form.onchange(); },
    block(value) { adminBusy = value; controller.sync(); },
    accountChanged() { allowed = false; context.auth.currentUser = {uid:'another-reader', emailVerified:true}; },
    update(data) { context.acceptFeatureAvailability(data); }
  };
}

(async () => {
  const denied = panel({owner:false});
  await denied.controller.refresh();
  assert.equal(denied.container.innerHTML, '');
  assert.equal(denied.calls.length, 0, 'non-owner does not receive editable controls or make an admin request');

  const p = panel({revision:4});
  assert.equal(p.save.disabled, true);
  assert.ok(Object.values(p.fields).every(field => field.disabled));
  await p.controller.refresh();
  assert.deepEqual(p.calls, [{action:'getFeatureAvailability'}]);
  assert.deepEqual(Object.fromEntries(Object.entries(p.fields).map(([key, field]) => [key, field.checked])), defaults);
  assert.equal(p.save.disabled, true, 'unchanged settings stay muted');
  p.change('facebook', true);
  assert.equal(p.save.disabled, false);
  p.change('facebook', false);
  assert.equal(p.save.disabled, true);
  p.change('facebook', true);
  await p.form.onsubmit(submit);
  assert.deepEqual(p.calls[1], {action:'setFeatureAvailability', flags:{...defaults, facebook:true}, expectedRevision:4});
  assert.deepEqual(p.cache(), {flags:{...defaults, facebook:true}, revision:5});
  assert.equal(p.save.disabled, true);
  assert.match(p.status.textContent, /saved/);
  assert.match(p.container.innerHTML, /<button type="submit" data-confirm-action disabled>Save Feature Settings/);
  assert.match(p.container.innerHTML, /does not delete accounts or sign out users/);
  assert.match(p.container.innerHTML, /service setup before enabling Facebook or Replacement Value Lookup/);
  p.block(true);
  assert.ok(Object.values(p.fields).every(field => field.disabled));
  assert.equal(p.refresh.disabled, true);
  p.block(false);

  let remote = {flags:clone(defaults), revision:1}, conflict = true;
  const concurrent = panel({request:async data => {
    if (data.action === 'getFeatureAvailability') return clone(remote);
    if (conflict) { conflict = false; remote = {flags:{...defaults, replacementLookup:true}, revision:2}; throw Object.assign(Error('Changed elsewhere'), {code:'functions/aborted'}); }
    assert.equal(data.expectedRevision, remote.revision);
    remote = {flags:data.flags, revision:remote.revision + 1};return clone(remote);
  }});
  await concurrent.controller.refresh();
  concurrent.change('facebook', true);
  await concurrent.form.onsubmit(submit);
  assert.equal(concurrent.fields.facebook.checked, true, 'local edit retained after CAS conflict');
  assert.equal(concurrent.fields.replacementLookup.checked, true, 'unrelated concurrent edit retained');
  assert.equal(concurrent.save.disabled, false);
  assert.match(concurrent.status.textContent, /changed elsewhere.*Review and save again/);
  assert.equal(concurrent.calls.filter(call => call.action === 'setFeatureAvailability').length, 1, 'conflict never retries a write automatically');
  await concurrent.form.onsubmit(submit);
  assert.deepEqual(remote, {flags:{...defaults, facebook:true, replacementLookup:true}, revision:3});

  let shouldFail = false;
  const failedConflict = panel({request:async data => {
    if (data.action === 'setFeatureAvailability') { shouldFail = true; throw Object.assign(Error('Changed'), {code:'aborted'}); }
    if (shouldFail) throw Error('Network unavailable');
    return {flags:clone(defaults), revision:0};
  }});
  await failedConflict.controller.refresh();failedConflict.change('replacementLookup', true);
  await failedConflict.form.onsubmit(submit);
  assert.equal(failedConflict.fields.replacementLookup.checked, true);
  assert.equal(failedConflict.save.disabled, true, 'failed conflict refresh prevents another stale save');
  const failedCalls = failedConflict.calls.length;
  await failedConflict.form.onsubmit(submit);
  assert.equal(failedConflict.calls.length, failedCalls);
  shouldFail = false;await failedConflict.controller.refresh();
  assert.equal(failedConflict.save.disabled, false);

  const protectedAccount = panel({request:async data => {
    if (data.action === 'getFeatureAvailability') return {flags:clone(defaults), revision:3};
    throw Object.assign(Error('An approved account needs an enabled sign-in method.'), {code:'functions/failed-precondition'});
  }});
  await protectedAccount.controller.refresh();protectedAccount.change('emailPassword', false);
  await protectedAccount.form.onsubmit(submit);
  assert.equal(protectedAccount.fields.emailPassword.checked, false, 'rejected edit stays available for correction');
  assert.equal(protectedAccount.cache().flags.emailPassword, true, 'rejection never publishes the draft');
  assert.match(protectedAccount.status.textContent, /enabled sign-in method/);

  let resolveSave;
  const pending = panel({request:async data => data.action === 'getFeatureAvailability' ? {flags:clone(defaults), revision:0} : new Promise(resolve => {resolveSave = resolve;})});
  await pending.controller.refresh();pending.change('facebook', true);
  const saving = pending.form.onsubmit(submit);
  assert.ok(Object.values(pending.fields).every(field => field.disabled));
  assert.equal(pending.save.disabled, true);
  await pending.form.onsubmit(submit);
  assert.equal(pending.calls.filter(call => call.action === 'setFeatureAvailability').length, 1);
  pending.accountChanged();resolveSave({flags:{...defaults, facebook:true}, revision:1});await saving;
  assert.equal(pending.cache().flags.facebook, false, 'late response from an old account is ignored');
  assert.ok(Object.values(pending.fields).every(field => field.disabled));
  assert.equal(pending.fields.facebook.checked, false, 'old account draft is cleared');

  const refreshed = panel();await refreshed.controller.refresh();refreshed.change('facebook', true);
  refreshed.update({flags:{...defaults, replacementLookup:true}, revision:2});
  assert.equal(refreshed.fields.facebook.checked, true);
  assert.equal(refreshed.fields.replacementLookup.checked, true);
  await refreshed.form.onsubmit(submit);
  assert.equal(refreshed.calls.at(-1).expectedRevision, 2);
  assert.equal(refreshed.calls.at(-1).flags.replacementLookup, true);
  refreshed.container.isConnected = false;
  refreshed.update({flags:clone(defaults), revision:4});
  assert.equal(refreshed.listeners.size, 0);
  console.log('PASS: owner-only feature controls, dirty Save state, exact revision CAS, concurrent edits, rejected saves, account switch and listener cleanup');
})().catch(error => {console.error(error);process.exitCode = 1;});
