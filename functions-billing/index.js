'use strict';

const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');
const { accountToken, catalog, receipt, InvalidPurchase, appleStore, playStore,
  verifyApple, verifyPlay } = require('./stores');
const { ledger, active } = require('./ledger');

initializeApp();
const db = getFirestore(), records = ledger(db);
const apple = defineSecret('TTC_APPLE_BILLING');
const environment = defineString('TTC_BILLING_MODE', { default:'off' });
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
  const entitled = current?.environment === 'production' && active(current,Date.now());
  const enabled = ['production','sandbox'].includes(environment.value());
  return { enabled, sandbox:environment.value() === 'sandbox', accountToken:accountToken(uid),
    products:enabled && !entitled ? catalog : {}, plan:entitled ? current.plan : null,
    store:entitled ? current.store : null, recurringStore:entitled ?
      current.recurringStore || (current.plan !== 'lifetime' ? current.store : null) : null };
});
exports.verifyStorePurchase = onCall({ ...options,secrets:[apple] }, async req => {
  const env = mode(), uid = await reader(req);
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
