'use strict';

const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');
const { billingEnabled, accountToken, catalog, receipt, InvalidPurchase, appleStore, playStore,
  verifyApple, verifyPlay } = require('./stores');
const { ledger, active } = require('./ledger');

initializeApp();
const db = getFirestore(), records = ledger(db);
const apple = defineSecret('TTC_APPLE_BILLING');
const environment = defineString('TTC_BILLING_MODE', { default:'off' });
const sandboxAccounts = defineString('TTC_BILLING_SANDBOX_UIDS', { default:'' });
const privacy = defineString('TTC_BILLING_PRIVACY_URL', { default:'' });
const terms = defineString('TTC_BILLING_TERMS_URL', { default:'' });
function publicPage(param) {
  const url = param.value();
  return /^https:\/\/(?:www\.)?thethousandthchapter\.com\/[^\s]+$/.test(url) ? url : null;
}
const options = { region:'us-central1', timeoutSeconds:60, maxInstances:10 };
function mode() {
  const value = environment.value();
  if (!['production','sandbox'].includes(value))
    throw new HttpsError('failed-precondition','Purchases are currently unavailable.');
  return value;
}
async function reader(request) {
  const uid = request.auth?.uid;
  if (!uid || request.auth.token?.email_verified !== true ||
      (await db.doc('approvedUsers/'+uid).get()).data()?.enabled !== true)
    throw new HttpsError('permission-denied','Sign in with your verified TTC account.');
  return uid;
}
function providers() {
  let ios, play;
  return (input, uid, env, now) => input.store === 'app-store'
    ? verifyApple(ios ||= appleStore(JSON.parse(apple.value()),env),input,uid,env,now)
    : verifyPlay(play ||= playStore(),input,uid,env,now);
}

exports.getBillingOptions = onCall(options,async req => {
  const uid = await reader(req);
  const current = (await db.doc('subscriptionEntitlements/'+uid).get()).data();
  const now = Date.now();
  const entitled = current?.environment === 'production' && active(current,now);
  const grace = entitled && current.source === 'billing' && current.inGracePeriod === true &&
    ['monthly','annual'].includes(current.plan) && ['google-play','app-store'].includes(current.store) &&
    Number.isSafeInteger(current.paidThroughMs) && current.paidThroughMs > now;
  const enabled = billingEnabled(environment.value(),uid,sandboxAccounts.value());
  const privacyUrl = publicPage(privacy), termsUrl = publicPage(terms);
  const checkout = enabled && (environment.value() === 'sandbox' || !!(privacyUrl && termsUrl));
  let products={};
  if(checkout&&!entitled){
    products={...catalog};
    const snapshot=environment.value()==='production'?await db.doc('billingStats/foundingLifetime').get():null;
    const sold=snapshot?.exists?snapshot.data().sold:0;
    if(Number.isSafeInteger(sold)&&sold>=0&&sold<500)delete products['ttc.premium.lifetime'];
    else delete products['ttc.premium.founding'];
  }
  return { enabled, privacyUrl, termsUrl, sandbox:environment.value() === 'sandbox', accountToken:accountToken(uid),
    products, plan:entitled ? current.plan : null,
    graceUntilMs:grace ? current.paidThroughMs : null,
    store:entitled ? current.store : null, recurringStore:entitled ?
      current.recurringStore || (current.plan !== 'lifetime' && current.store !== 'ttc-beta' ? current.store : null) : null };
});
exports.verifyStorePurchase = onCall({ ...options,secrets:[apple] }, async req => {
  const env = mode(), uid = await reader(req);
  if (!billingEnabled(env,uid,sandboxAccounts.value()))
    throw new HttpsError('permission-denied','Store testing is unavailable for this account.');
  try {
    return await records.verify(uid,receipt(req.data),env,providers());
  } catch (error) {
    // Never forward provider errors, authorization headers, tokens or JWS payloads.
    if (error instanceof InvalidPurchase)
      throw new HttpsError('failed-precondition','This purchase could not be matched to your TTC account.');
    throw new HttpsError('unavailable','Verification is delayed. Use Restore Purchases to retry.');
  }
});
exports.refreshStorePurchases = onSchedule({ ...options, secrets:[apple], schedule:'every 5 minutes',
  maxInstances:1, timeoutSeconds:270 },async () => {
  if (environment.value() === 'off') return;
  const { failures } = await records.refresh(mode(),providers());
  if (failures) console.warn('Store verification retries scheduled', { failures });
});
