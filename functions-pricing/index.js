'use strict';

const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {SecretManagerServiceClient} = require('@google-cloud/secret-manager');
const {HttpsError, onCall} = require('firebase-functions/v2/https');
const {replacementQuoteService} = require('./replacement-quote');
const {booksRunKeyLoader} = require('./booksrun-key');

initializeApp();
const handler = replacementQuoteService({
  db: getFirestore(),
  project: () => process.env.GCLOUD_PROJECT,
  apiKey: booksRunKeyLoader(() => new SecretManagerServiceClient()),
  HttpsError
});

exports.getReplacementQuote = onCall({
  region: 'us-central1',
  maxInstances: 3,
  timeoutSeconds: 30
}, require("./maintenance").guarded(getFirestore,HttpsError,handler));
