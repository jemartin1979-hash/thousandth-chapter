'use strict';

const { createHash } = require('node:crypto');
const { AppStoreServerAPIClient, SignedDataVerifier, Environment, Type, Status } =
  require('@apple/app-store-server-library');
const { GoogleAuth } = require('google-auth-library');

const appId = 'com.thethousandthchapter.app';
const catalog = Object.freeze({
  'ttc.premium.monthly': 'monthly',
  'ttc.premium.annual': 'annual',
  'ttc.premium.lifetime': 'lifetime',
  'ttc.premium.founding': 'lifetime',
});
const hash = value => createHash('sha256').update(value).digest('hex');

// Selection as a beta reader does not make the store account a license tester.
function billingEnabled(mode, uid, sandboxAccounts) {
  if (mode === 'production') return true;
  if (mode !== 'sandbox' || !uid || typeof sandboxAccounts !== 'string') return false;
  return sandboxAccounts.split(',').some(value => value.trim() === uid);
}

function accountToken(uid) {
  // A stable, opaque UUIDv8. Neither native store receives an email or Firebase UID.
  const h = hash('ttc:billing:v1:' + uid);
  return [h.slice(0,8), h.slice(8,12), '8'+h.slice(13,16), 'a'+h.slice(17,20), h.slice(20,32)].join('-');
}

class InvalidPurchase extends Error {}
function check(ok) {
  if (!ok) throw new InvalidPurchase('This purchase could not be matched to your TTC account.');
}

function receipt(data) {
  check(data && Object.keys(data).sort().join(',') === 'productId,store,token');
  const { store, productId, token } = data;
  check(typeof productId === 'string' && Object.hasOwn(catalog, productId));
  check(typeof token === 'string' && (
    (store === 'app-store' && /^[0-9]{1,32}$/.test(token)) ||
    (store === 'google-play' && /^[\w.~-]{10,2048}$/.test(token))
  ));
  return { store, productId, token };
}

function appleStore(config, mode) {
  const environment = mode === 'production' ? Environment.PRODUCTION : Environment.SANDBOX;
  const { key, keyId, issuerId, appAppleId, roots } = config;
  check(Number.isSafeInteger(appAppleId) && appAppleId > 0 && roots?.length > 0);
  const api = new AppStoreServerAPIClient(key, keyId, issuerId, appId, environment);
  const verifier = new SignedDataVerifier(roots.map(s => Buffer.from(s,'base64')), true,
    environment, appId, appAppleId);
  return { api, decode: jws => verifier.verifyAndDecodeTransaction(jws),
    decodeRenewal: jws => verifier.verifyAndDecodeRenewalInfo(jws) };
}

// Funding never grants access. Missing price evidence stays unclassified.
function appleFunding(t){
  return Number.isSafeInteger(t.price)&&t.price>=0&&/^[A-Z]{3}$/.test(t.currency||'')
    ? {funding:t.price>0?'paid':'complimentary'} : {};
}
async function verifyApple({ api, decode, decodeRenewal }, input, uid, mode, now) {
  const environment = mode === 'production' ? Environment.PRODUCTION : Environment.SANDBOX;
  async function verifySigned(jws) {
    check(typeof jws === 'string' && jws.length > 0);
    const t = await decode(jws);
    check(t.bundleId === appId && t.environment === environment &&
      t.appAccountToken?.toLowerCase() === accountToken(uid) &&
      t.inAppOwnershipType === 'PURCHASED' && Object.hasOwn(catalog, t.productId) &&
      typeof t.originalTransactionId === 'string' && /^\d+$/.test(t.originalTransactionId) &&
      Number.isSafeInteger(t.purchaseDate) && t.purchaseDate > 0 && t.purchaseDate <= now + 60000);
    return t;
  }
  const initial = await verifySigned((await api.getTransactionInfo(input.token)).signedTransactionInfo);
  check(initial.transactionId === input.token && initial.productId === input.productId);
  const id = initial.originalTransactionId;
  if (catalog[initial.productId] === 'lifetime') {
    check(initial.type === Type.NON_CONSUMABLE && initial.expiresDate == null);
    return { ...appleFunding(initial), id, plan:'lifetime', paidThroughMs:null, revoked:initial.revocationDate != null };
  }
  // A restored or retried old transaction must not roll back a later renewal or upgrade.
  check(initial.type === Type.AUTO_RENEWABLE_SUBSCRIPTION);
  const statuses = await api.getAllSubscriptionStatuses(id);
  check(statuses.bundleId === appId && statuses.environment === environment);
  const current = statuses.data?.flatMap(g => g.lastTransactions || [])
    .find(t => t.originalTransactionId === id);
  check(current && [Status.ACTIVE,Status.EXPIRED,Status.BILLING_RETRY,
    Status.BILLING_GRACE_PERIOD,Status.REVOKED].includes(current.status));
  const t = await verifySigned(current.signedTransactionInfo);
  const plan = catalog[t.productId];
  check(t.originalTransactionId === id && t.type === Type.AUTO_RENEWABLE_SUBSCRIPTION &&
    plan !== 'lifetime' && Number.isSafeInteger(t.expiresDate) && t.expiresDate > t.purchaseDate);
  const revoked = t.revocationDate != null || current.status === Status.REVOKED || t.isUpgraded === true;
  if (!revoked && current.status === Status.BILLING_GRACE_PERIOD) {
    // Grace is controlled by Apple. Never derive a new term by adding time to a late payment.
    check(typeof current.signedRenewalInfo === 'string' && current.signedRenewalInfo.length > 0);
    const renewal = await decodeRenewal(current.signedRenewalInfo);
    check(renewal.originalTransactionId === id && renewal.productId === t.productId &&
      renewal.environment === environment && renewal.isInBillingRetryPeriod === true &&
      (renewal.appAccountToken == null || renewal.appAccountToken.toLowerCase() === accountToken(uid)) &&
      Number.isSafeInteger(renewal.gracePeriodExpiresDate) && renewal.gracePeriodExpiresDate > t.expiresDate);
    return { ...appleFunding(t), id, plan, paidThroughMs:t.expiresDate, revoked:false, graceUntilMs:renewal.gracePeriodExpiresDate };
  }
  return { ...appleFunding(t), id, plan, paidThroughMs:t.expiresDate,
    ...(!revoked && current.status === Status.BILLING_RETRY ? {billingRetry:true} : {}),
    revoked:revoked ||
    (current.status !== Status.ACTIVE && t.expiresDate > now) };
}

function playStore() {
  const auth = new GoogleAuth({ scopes:['https://www.googleapis.com/auth/androidpublisher'] });
  return async (path, method='GET') => {
    const client = await auth.getClient();
    const url = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + appId + (path.startsWith('orders/') ? '/' : '/purchases/') + path;
    return (await client.request({ url, method, timeout:12000, ...(method === 'POST' ? {data:{}} : {}) })).data;
  };
}

async function verifyPlay(request, input, uid, mode, now) {
  const { productId, token } = input;
  const plan = catalog[productId], lifetime = plan === 'lifetime';
  const path = (lifetime ? 'productsv2' : 'subscriptionsv2') + '/tokens/' + encodeURIComponent(token);
  const data = await request(path);
  const test = lifetime ? data.testPurchaseContext != null : data.testPurchase != null;
  check(test === (mode === 'sandbox'));
  const owner = lifetime ? data.obfuscatedExternalAccountId : data.externalAccountIdentifiers?.obfuscatedExternalAccountId;
  check(owner === accountToken(uid));
  const items = lifetime ? data.productLineItem : data.lineItems;
  check(items?.length === 1 && items[0].productId === productId);
  let paidThroughMs = null, revoked = false;
  if (lifetime) {
    const state = data.purchaseStateContext?.purchaseState;
    check(['PURCHASED','CANCELLED'].includes(state));
    check((items[0].quantity ?? 1) === 1 && items[0].consumptionState !== 'CONSUMPTION_STATE_CONSUMED');
    revoked = state !== 'PURCHASED';
  } else {
    const state = data.subscriptionState;
    check(['ACTIVE','CANCELED','EXPIRED','IN_GRACE_PERIOD','ON_HOLD','PAUSED']
      .some(s => state === 'SUBSCRIPTION_STATE_' + s));
    paidThroughMs = Date.parse(items[0].expiryTime);
    check(Number.isSafeInteger(paidThroughMs) && paidThroughMs > 0);
    revoked = paidThroughMs > now && !['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_CANCELED',
      'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'].includes(state);
  }
  check(['ACKNOWLEDGEMENT_STATE_PENDING','ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED'].includes(data.acknowledgementState));
  const ack = !revoked && (lifetime || paidThroughMs > now) &&
    data.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING';
  // Play returns an updated expiryTime during grace. Keep that exact deadline,
  // including accelerated test terms. Recovery replaces it with the store's new expiry.
  const grace = !lifetime && data.subscriptionState === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
  const orderId=lifetime?data.orderId:items[0].latestSuccessfulOrderId;
  let funding;
  if(mode==='production'&&!revoked&&typeof orderId==='string'&&orderId){
    // Only the verified Play response supplies this identifier. Never accept a
    // price or a funding label from a phone. A reporting outage cannot deny access.
    try{
      const order=await request('orders/'+encodeURIComponent(orderId));
      const money=order.total, units=money?.units??'0', nanos=money?.nanos??0;
      if(order.orderId===orderId&&order.purchaseToken===token&&order.state==='PROCESSED'&&
         /^[A-Z]{3}$/.test(money?.currencyCode||'')&&/^\d+$/.test(units)&&
         Number.isSafeInteger(nanos)&&nanos>=0&&nanos<1000000000)
        funding=Number(units)>0||nanos>0?'paid':'complimentary';
    }catch{ /* Keep access independent of the optional order detail. */ }
  }
  return { ...(funding?{funding,orderId}:{}), id:token, plan, paidThroughMs, revoked,
    ...(grace ? {graceUntilMs:paidThroughMs} : {}),
    ...(!lifetime && data.subscriptionState === 'SUBSCRIPTION_STATE_ON_HOLD' ? {billingRetry:true} : {}),
    replaces: !lifetime && !revoked && data.linkedPurchaseToken || null,
    acknowledge:ack ? () => request((lifetime ? 'products' : 'subscriptions') + '/' +
      productId + '/tokens/' + encodeURIComponent(token) + ':acknowledge', 'POST') : null };
}

module.exports = { billingEnabled, accountToken, appId, catalog, hash, receipt, InvalidPurchase, appleStore, playStore,
  verifyApple, verifyPlay };
