'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { billingEnabled, appId, accountToken, receipt, InvalidPurchase, verifyApple, verifyPlay, catalog } = require('./stores');
const { nextCheck, selectGrant } = require('./ledger');
const { resolveSubscriptionAccess } = require('../functions/subscription-access');
const now = Date.now(), uid = 'reader', account = accountToken(uid);
const [monthly,annual,lifetime] = Object.keys(catalog);
const apple = { store:'app-store', token:'12345', productId:monthly };
const play = { store:'google-play', token:'abc-1234.efg_h', productId:annual };
const transaction = { bundleId:appId, transactionId:apple.token, originalTransactionId:'123',
  appAccountToken:account.toUpperCase(), environment:'Production', productId:monthly, purchaseDate:now-10000,
  expiresDate:now+10000, inAppOwnershipType:'PURCHASED', type:'Auto-Renewable Subscription' };
const google = { externalAccountIdentifiers:{obfuscatedExternalAccountId:account},
  lineItems:[{productId:annual, expiryTime:new Date(now+10000).toISOString()}],
  subscriptionState:'SUBSCRIPTION_STATE_ACTIVE', acknowledgementState:'ACKNOWLEDGEMENT_STATE_PENDING' };
const purchase = { obfuscatedExternalAccountId:account, productLineItem:[{ productId:lifetime }],
  purchaseStateContext:{purchaseState:'PURCHASED'}, acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED' };
function appleApi(initial={}, latest={}, status=1) {
  return {
    api:{
      getTransactionInfo:async id => {assert.equal(id,apple.token);return {signedTransactionInfo:'initial'}},
      getAllSubscriptionStatuses:async id => {
        assert.equal(id,'123');
        return {bundleId:appId,environment:'Production',data:[{lastTransactions:[
          {originalTransactionId:id,status,signedTransactionInfo:'latest'}]}]};
      }
    },
    decode:async jws => ({ ...transaction,...(jws==='initial' ? initial : latest) }),
  };
}
const checkApple = (api, input=apple) => verifyApple(api,input,uid,'production',now);
const checkPlay = (overrides, input=play) => verifyPlay(async () => ({...google,...overrides}),input,uid,'production',now);

test('Only authenticated-account store references can be submitted, without client grant fields',()=>{
  assert.deepEqual(receipt(apple),apple);
  assert.deepEqual(receipt(play),play);
  for (const patch of [{plan:'lifetime'},{uid:'other'},{store:'ttc-beta'},{environment:'sandbox'},
    {productId:'constructor'},{token:'../12345'},{productId:'made.up'}])
    assert.throws(()=>receipt({...apple,...patch}),InvalidPurchase);
  assert.match(account,/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.notEqual(account,accountToken('other'));
});
test('Apple verifies original purchase plus newest signed transaction, including plan changes',async()=>{
  const result = await checkApple(appleApi({expiresDate:now-1},{productId:annual,transactionId:'67890'}));
  assert.deepEqual(result,{id:'123',plan:'annual',paidThroughMs:now+10000,revoked:false});
  for (const patch of [{bundleId:'other'},{environment:'Sandbox'},{appAccountToken:accountToken('other')},
    {appAccountToken:null},{inAppOwnershipType:'FAMILY_SHARED'},{productId:'unknown'},{type:'Consumable'}]) {
    await assert.rejects(checkApple(appleApi(patch)),InvalidPurchase);
    await assert.rejects(checkApple(appleApi({},patch)),InvalidPurchase);
  }
  await assert.rejects(checkApple(appleApi({transactionId:'wrong'})),InvalidPurchase);
  await assert.rejects(checkApple(appleApi({},{originalTransactionId:'wrong'})),InvalidPurchase);
  await assert.rejects(checkApple({...appleApi(),decode:async()=>{throw Error('bad signature')}}),/bad signature/);
});
test('Apple handles revocation, annual expiry and non-consumable Lifetime',async()=>{
  assert.equal((await checkApple(appleApi({},{},5))).revoked,true);
  const result = await checkApple(appleApi({},{productId:annual,expiresDate:now-1},2));
  assert.equal(resolveSubscriptionAccess({...result,store:'app-store',environment:'production'},now).mobileLibrary,'annual-read-only');
  const item={productId:lifetime,type:'Non-Consumable',expiresDate:undefined};
  const input={...apple,productId:lifetime};
  assert.equal((await checkApple(appleApi(item),input)).plan,'lifetime');
  assert.equal((await checkApple(appleApi({...item,revocationDate:now}),input)).revoked,true);
  await assert.rejects(checkApple(appleApi({...item,type:'Consumable'}),input),InvalidPurchase);
});
test('Play cancellation retains paid term, hold suspends, invalid or pending orders never grant',async()=>{
  const cancelled=await checkPlay({subscriptionState:'SUBSCRIPTION_STATE_CANCELED'});
  assert.equal(cancelled.revoked,false);
  assert.equal(cancelled.paidThroughMs,now+10000);
  assert.equal((await checkPlay({subscriptionState:'SUBSCRIPTION_STATE_ON_HOLD'})).revoked,true);
  for (const patch of [{subscriptionState:'SUBSCRIPTION_STATE_PENDING'},{testPurchase:{}},
    {externalAccountIdentifiers:{}},{lineItems:[{...google.lineItems[0],productId:monthly}]},
    {lineItems:[{productId:annual,expiryTime:'bad'}]},{acknowledgementState:'unknown'}])
    await assert.rejects(checkPlay(patch),InvalidPurchase);
  const testOrder = await verifyPlay(async()=>({...google,testPurchase:{}}),play,uid,'sandbox',now);
  assert.equal(testOrder.revoked,false);
  await assert.rejects(verifyPlay(async()=>google,play,uid,'sandbox',now),InvalidPurchase);
});
test('Play uses the exact products and subscriptions endpoints, deferring acknowledgement',async()=>{
  for (const [data,input,path] of [[purchase,{...play,productId:lifetime},'products'],[google,play,'subscriptions']]) {
    const calls=[];
    const result=await verifyPlay(async (url,method='GET')=>{
      calls.push([url,method]);return {...data,acknowledgementState:'ACKNOWLEDGEMENT_STATE_PENDING'};
    },input,uid,'production',now);
    assert.deepEqual(calls,[[path+'v2/tokens/'+input.token,'GET']]);
    await result.acknowledge();
    assert.deepEqual(calls[1],[path+'/'+input.productId+'/tokens/'+input.token+':acknowledge','POST']);
  }
  const input={...play,productId:lifetime};
  assert.equal((await checkPlay({...purchase,purchaseStateContext:{purchaseState:'CANCELLED'}},input)).revoked,true);
  for(const patch of [{testPurchaseContext:{}},{obfuscatedExternalAccountId:'another'},
    {purchaseStateContext:{purchaseState:'PENDING'}},{productLineItem:[{productId:lifetime,quantity:2}]}])
    await assert.rejects(checkPlay({...purchase,...patch},input),InvalidPurchase);
});
test('Only server-issued beta Lifetime grants work across mobile and web. Existing subscribers retain management.',()=>{
  const tester = {store:'ttc-beta', environment:'production',plan:'lifetime',revoked:false,paidThroughMs:null};
  const recurring = {...tester,store:'google-play',plan:'monthly',paidThroughMs:now+1000};
  const best = selectGrant([recurring,tester],now);
  assert.equal(best.recurringStore,'google-play');
  assert.equal(best.plan,'lifetime');
  assert.equal(resolveSubscriptionAccess(best,now).canUseWeb,true);
  assert.equal(resolveSubscriptionAccess(tester,now).tier,'free');
  assert.equal(resolveSubscriptionAccess({...best,plan:'annual',paidThroughMs:now+10},now).tier,'free');
  assert.equal(resolveSubscriptionAccess({...best,revoked:true},now).tier,'free');
  assert.equal(selectGrant([{...tester,environment:'sandbox'},recurring],now).plan,'monthly');
  assert.equal(nextCheck(recurring,now),now+1000);
});
test('Functions load with checkout disabled by default and without any secrets',async()=>{
  const functions = require('./index');
  await assert.rejects(functions.getBillingOptions.run({}), {code:'permission-denied'});
  await assert.rejects(functions.verifyStorePurchase.run({}), {code:'failed-precondition'});
});
test('Only owner-selected testers can claim beta Lifetime, including eligible legacy invitations',()=>{
  const { selectedTester, testerCheck } = require('./tester.cjs');
  const { OWNER_UID } = require('../functions-push/beta-owner');
  const email='selected@example.test';
  const roster={email,approvedBy:OWNER_UID,status:'claimed',claimedUid:uid};
  const invitation={email,createdBy:OWNER_UID,status:'accepted',acceptedUid:uid};
  assert.equal(selectedTester(uid,email,roster),true);
  assert.equal(selectedTester(uid,email,null,invitation),true);
  assert.equal(selectedTester(uid,email,null,null),false);
  assert.equal(selectedTester(uid,email,null,{...invitation,createdBy:'friend'}),false);
  for (const patch of [{claimedUid:'other'},{approvedBy:'other'},{status:'removed'},{status:'approved'},{email:'old@example.test'}])
    assert.equal(selectedTester(uid,email,{...roster,...patch},invitation),false);
  assert.throws(()=>testerCheck({},{email,uid,emailVerified:false}),/verified/);
  assert.throws(()=>testerCheck({},{email,uid,emailVerified:true,disabled:true}),/verified/);
});

test('Sandbox checkout and verification require an explicit test UID, separate from beta status',()=>{
  for (const list of [undefined, '', '*', 'reader2', 'other, read', 'reader@example.test'])
    assert.equal(billingEnabled('sandbox',uid,list),false);
  assert.equal(billingEnabled('sandbox',uid,'other, reader, next'),true);
  assert.equal(billingEnabled('off',uid,uid),false);
  assert.equal(billingEnabled('other',uid,uid),false);
  assert.equal(billingEnabled('production',uid,''),true);
});

const dayMs = 86400000;
function appleGrace(patch={},latest={}) {
  const result=appleApi({},{purchaseDate:now-31*dayMs,expiresDate:now-dayMs,...latest},4);
  const get=result.api.getAllSubscriptionStatuses;
  result.api.getAllSubscriptionStatuses=async id=>{
    const data=await get(id);
    data.data[0].lastTransactions[0].signedRenewalInfo='signed-renewal';
    return data;
  };
  result.decodeRenewal=async signed=>{
    assert.equal(signed,'signed-renewal');
    return {originalTransactionId:'123',productId:monthly,environment:'Production',appAccountToken:account,
      isInBillingRetryPeriod:true,gracePeriodExpiresDate:now+2*dayMs,...patch};
  };
  return result;
}
function accessAt(row, store, when) {
  return resolveSubscriptionAccess(selectGrant([{...row,store,environment:'production'}],when),when);
}
test('Apple grace requires matching signed renewal data and ends exactly at its deadline',async()=>{
  const item=await checkApple(appleGrace());
  assert.equal(item.paidThroughMs,now-dayMs);
  assert.equal(nextCheck(item,now),now+300000);
  assert.equal(accessAt(item,'app-store',now+2*dayMs-1).tier,'premium');
  assert.equal(accessAt(item,'app-store',now+2*dayMs).tier,'free');
  const annualItem=await checkApple(appleGrace({productId:annual},{productId:annual}));
  assert.equal(accessAt(annualItem,'app-store',now+2*dayMs).mobileLibrary,'annual-read-only');
  for (const patch of [{originalTransactionId:'000'},{productId:annual},{environment:'Sandbox'},
    {gracePeriodExpiresDate:now-dayMs},{gracePeriodExpiresDate:null},{isInBillingRetryPeriod:false},
    {appAccountToken:accountToken('other')}])
    await assert.rejects(checkApple(appleGrace(patch)),InvalidPurchase);
  await assert.rejects(checkApple(appleApi({},{},4)),InvalidPurchase);
  await assert.rejects(checkApple({...appleGrace(),decodeRenewal:async()=>{throw Error('bad signature')}}),/bad signature/);
  assert.equal((await checkApple(appleGrace({},{revocationDate:now}))).revoked,true);
  assert.equal((await checkApple(appleGrace({},{isUpgraded:true}))).revoked,true);
  const retry=await checkApple(appleApi({},{expiresDate:now-1},3));
  assert.equal(accessAt(retry,'app-store',now).tier,'free');
  const restored=await checkApple(appleApi({},{expiresDate:now+29*dayMs}));
  assert.equal(accessAt(restored,'app-store',now).paidThroughMs,now+29*dayMs);
  assert.equal(restored.graceUntilMs,undefined);
});
test('Play day-five recovery uses original renewal dates for both plans, with no extra days',async()=>{
  const due=Date.parse('2026-12-01T12:00:00Z'),end=due+5*dayMs;
  const pay=end-1;
  for (const [productId,renewal] of [[monthly,'2027-01-01T12:00:00Z'],[annual,'2027-12-01T12:00:00Z']]) {
    const lookup=(state,expiry)=>verifyPlay(async()=>({...google,
      subscriptionState:'SUBSCRIPTION_STATE_'+state,
      acknowledgementState:'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
      lineItems:[{productId,expiryTime:new Date(expiry).toISOString()}]}),{...play,productId},uid,'production',pay);
    const grace=await lookup('IN_GRACE_PERIOD',end);
    assert.equal(accessAt(grace,'google-play',pay).tier,'premium');
    assert.equal(accessAt(grace,'google-play',pay).graceStore,'google-play');
    assert.equal(accessAt(grace,'google-play',end).graceStore,undefined);
    assert.equal(nextCheck(grace,pay),end);
    assert.equal(accessAt(grace,'google-play',end).tier,'free');
    assert.equal(accessAt(grace,'google-play',end).mobileLibrary,productId===annual?'annual-read-only':'free');
    const recovered=await lookup('ACTIVE',Date.parse(renewal));
    assert.equal(recovered.graceUntilMs,undefined);
    assert.equal(accessAt(recovered,'google-play',pay).paidThroughMs,Date.parse(renewal));
    assert.equal(accessAt(recovered,'google-play',pay).graceStore,undefined);
    assert.equal(accessAt(recovered,'google-play',Date.parse(renewal)).tier,'free');
    assert.equal(accessAt(await lookup('ON_HOLD',end),'google-play',pay).tier,'free');
  }
});

test('Store retry after grace stays scheduled past day 45 without extending Premium',async()=>{
  const day50=now+50*dayMs;
  const retry=await checkApple(appleApi({},{expiresDate:now-1},3));
  const hold=await checkPlay({subscriptionState:'SUBSCRIPTION_STATE_ON_HOLD',
    lineItems:[{productId:annual,expiryTime:new Date(now-1).toISOString()}]});
  for(const [store,row,mode] of [['app-store',retry,'free'],['google-play',hold,'annual-read-only']]){
    assert.equal(row.billingRetry,true);
    assert.equal(nextCheck(row,now),now+15*60000);
    assert.equal(nextCheck(row,day50),day50+3600000);
    assert.equal(nextCheck({...row,superseded:true},day50),null);
    const access=accessAt(row,store,day50);
    assert.equal(access.mobileLibrary,mode);
    assert.equal(access.tier,'free');
    assert.equal(access.canUseWeb,false);
    assert.equal(access.graceStore,undefined);
    assert.equal(access.canExportFullCollectionCsv,true);
  }
  const expiredApple=await checkApple(appleApi({},{expiresDate:now-1},2));
  const expiredPlay=await checkPlay({subscriptionState:'SUBSCRIPTION_STATE_EXPIRED',
    lineItems:[{productId:annual,expiryTime:new Date(now-1).toISOString()}]});
  for(const expired of [expiredApple,expiredPlay]){
    assert.equal(expired.billingRetry,undefined);
    assert.equal(nextCheck(expired,day50),null);
  }
  assert.throws(()=>receipt({...play,billingRetry:true}),InvalidPurchase);
});
