const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const source = fs.readFileSync('app.js', 'utf8');
const policy = source.slice(source.indexOf('let webSubscriptionAccess='), source.indexOf('async function startCloud()'));

function fixture(data) {
  let now = 100;
  const user = { uid:'account' };
  const ctx = vm.createContext({
    cloudUser:user, auth:{ currentUser:user }, sdk:{ getApp:()=>({}) },
    firebaseModule:async()=>({getFunctions:()=>({}),httpsCallable:()=>async()=>({data})}),
    Date:{now:()=>now},
  });
  vm.runInContext(policy,ctx);
  return {ctx, setTime:value=>{now=value}};
}

test('web requires server-confirmed paid access and stops at expiration', async () => {
  const {ctx,setTime}=fixture({canUseWeb:true,paidThroughMs:101});
  await ctx.requireWebSubscription('account');
  assert.equal(ctx.webSubscriptionIsCurrent('account'),true);
  assert.equal(ctx.webSubscriptionIsCurrent('other'),false);
  setTime(101);
  assert.equal(ctx.webSubscriptionIsCurrent('account'),false);
});

test('Free, stale, malformed and cross-account responses cannot enable web access', async () => {
  for(const data of [null,{canUseWeb:false},{canUseWeb:true,paidThroughMs:100},{canUseWeb:true,paidThroughMs:'101'}]){
    const {ctx}=fixture(data);
    await assert.rejects(ctx.requireWebSubscription('account'),{code:'subscription-web-required'});
    assert.equal(ctx.webSubscriptionIsCurrent('account'),false);
  }
  const {ctx}=fixture({canUseWeb:true,paidThroughMs:null});
  ctx.auth.currentUser={uid:'other'};
  await assert.rejects(ctx.requireWebSubscription('account'),/Account changed/);
  assert.equal(ctx.webSubscriptionIsCurrent('account'),false);
});
