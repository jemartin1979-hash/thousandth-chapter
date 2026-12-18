'use strict';
const {initializeApp}=require('firebase-admin/app');
const {getAppCheck}=require('firebase-admin/app-check');
const fs=require('node:fs');
const path=require('node:path');
const PROJECT='thousandth-chapter',NUMBER='117940933133';
const config=JSON.parse(process.env.TTC_QA_WEB_CONFIG||'{}');
const siteKey=process.env.TTC_QA_APP_CHECK_SITE_KEY||'';
if((process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT)!==PROJECT||config.projectId!==PROJECT||!new RegExp('^1:'+NUMBER+':web:[a-f0-9]+$').test(config.appId||'')||config.authDomain!==PROJECT+'.firebaseapp.com'||typeof config.apiKey!=='string'||!/^[A-Za-z0-9_-]{20,120}$/.test(siteKey))throw Error('QA project, exact web app and registered site key required.');
const app=initializeApp({projectId:PROJECT});
const html=fs.readFileSync(path.join(__dirname,'probe.html'),'utf8').replace('__TTC_QA_CONFIG__',JSON.stringify({apiKey:config.apiKey,projectId:PROJECT,authDomain:config.authDomain,appId:config.appId,siteKey}).replace(/</g,'\\u003c'));
exports.ttcQa100AppCheckProbe=async(req,res)=>{
 res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff');
 if(req.method==='GET'&&req.path==='/')return res.type('html').send(html);
 if(req.method!=='POST'||req.path!=='/')return res.status(404).json({status:'not found'});
 const token=req.get('X-Firebase-AppCheck');
 if(typeof token!=='string'||token.length<16||token.length>12000)return res.status(403).json({status:'DENIED'});
 try{
  const verified=await getAppCheck(app).verifyToken(token);
  if(verified.appId!==config.appId)return res.status(403).json({status:'DENIED'});
  return res.json({status:'PASS'});
 }catch{return res.status(403).json({status:'DENIED'})}
};
