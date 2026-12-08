'use strict';

const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {defineSecret} = require('firebase-functions/params');
const {HttpsError, onCall} = require('firebase-functions/v2/https');
const {replacementQuoteService} = require('./replacement-quote');

initializeApp();
const booksRunApiKey = defineSecret('BOOKSRUN_API_KEY');
const handler = replacementQuoteService({
  db: getFirestore(),
  project: () => process.env.GCLOUD_PROJECT,
  apiKey: () => booksRunApiKey.value(),
  HttpsError
});

exports.getReplacementQuote = onCall({
  region: 'us-central1',
  maxInstances: 3,
  timeoutSeconds: 30,
  secrets: [booksRunApiKey]
}, handler);
