'use strict';
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
const {pushService}=require('./push');
initializeApp();
const service=()=>pushService({db:getFirestore(),messaging:getMessaging(),HttpsError,project:()=>process.env.GCLOUD_PROJECT});
exports.nativePush=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:30},request=>service().callable(request));
exports.notifyLibraryConnectionPush=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:60,document:'libraryConnectionsV1/{id}'},event=>service().event(event));
exports.notifySharedBookPush=onDocumentWritten({region:'us-central1',maxInstances:3,timeoutSeconds:120,document:'users/{uid}/books/{bookId}'},event=>service().bookEvent(event));

const {profileConnections}=require('./connections');
exports.libraryProfileConnections=onCall({region:'us-central1',maxInstances:3,timeoutSeconds:45},request=>profileConnections({db:getFirestore(),HttpsError,project:()=>process.env.GCLOUD_PROJECT})(request));
