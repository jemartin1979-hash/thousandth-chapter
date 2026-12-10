"use strict";
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {nativeAccountSession}=require('./native-account-session');
initializeApp();
exports.nativeAccountSession=onCall({region:'us-central1',maxInstances:2,timeoutSeconds:30},request=>
 nativeAccountSession(request,{auth:getAuth(),db:getFirestore(),project:()=>process.env.GCLOUD_PROJECT,
  fail:(code,message)=>{throw new HttpsError(code,message)}}));
