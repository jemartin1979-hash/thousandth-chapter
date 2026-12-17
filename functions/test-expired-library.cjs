'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {expiredLibrary,projectBook,metadata}=require('./expired-library');
const {resolveSubscriptionAccess}=require('./subscription-access');
const paid={store:'google-play',environment:'production',plan:'monthly',paidThroughMs:100,revoked:false};
const auth={uid:'owner',token:{email_verified:true}};
const request={auth,data:{purpose:'view',plan:'monthly',endedAtMs:100}};
const reject=(code,message)=>{throw Object.assign(Error(message),{code})};

test('only approved verified owners of the current expired production plan reach retained books',async()=>{
 let approved=true,deleting=false,plan=paid,entitlementReads=0;
 const db={
  runTransaction:async(cb,options)=>{
   assert.equal(options.readOnly,true);
   return cb({get:async path=>{assert.equal(path,'approvedUsers/owner');return {data:()=>({enabled:approved,deleting})}}});
  },
  doc:x=>x,collection:path=>{assert.equal(path,'users/owner/books');return {select(){throw Error('read attempted')}}}
 };
 const page=expiredLibrary({db,reject,readAccess:async(uid,tx)=>{
  entitlementReads++;assert.equal(uid,'owner');assert.ok(tx);return resolveSubscriptionAccess(plan,100);
 }});
 for(const bad of [undefined,{uid:'owner',token:{email_verified:false}}])
  await assert.rejects(page({...request,auth:bad}),{code:'permission-denied'});
 for(const overrides of [{uid:'another'},{cursor:'x/y'},{purpose:'backup'},{cursor:''},{endedAtMs:null}])
  await assert.rejects(page({auth,data:{...request.data,...overrides}}),{code:'invalid-argument'});
 approved=false;await assert.rejects(page(request),{code:'permission-denied'});approved=true;
 deleting=true;await assert.rejects(page(request),{code:'permission-denied'});deleting=false;
 assert.equal(entitlementReads,0,'denied approval never reads entitlement or retained books');
 for(const grant of [null,{...paid,plan:'annual'},{...paid,environment:'sandbox'},{...paid,revoked:true},
    {...paid,plan:'lifetime'},{...paid,paidThroughMs:99},{...paid,paidThroughMs:101}]){
  plan=grant;
  for(const purpose of ['view','csv'])
   await assert.rejects(page({auth,data:{...request.data,purpose}}),{code:'permission-denied'});
 }
 plan=paid;
 await assert.rejects(page(request),/read attempted/);
});

test('export metadata includes dates and prices without attachments, hidden notes or raw cloud fields',()=>{
 const raw={id:'spoof',title:'ABC',price:16.25,priority:'High',condition:'Like New',valuationNotes:'Value',cover:'data:image/jpeg;base64,abc',
  insuranceDocuments:[{data:'secret'}],signaturePhoto:'secret',userProfile:{name:'secret'},
  readings:[{started:'2000-01-01'},{started:'2025-01-01',finished:'2025-01-30',note:'secret'}]};
 const ref={id:'real',data:()=>raw};
 assert.deepEqual(projectBook(ref,false),{id:'real',title:'ABC',price:16.25,valuationNotes:'Value',
  readings:[{started:'2025-01-01',finished:'2025-01-30'}]});
 assert.equal(projectBook(ref,true).cover,raw.cover);
 assert.doesNotMatch(JSON.stringify(projectBook(ref,true)),/secret/);
 assert.equal(metadata.includes('cover'),false);
 for (const field of ['priority','condition']) {
  assert.ok(!metadata.includes(field),field+' must be excluded from archive reads');
  for (const view of [true,false]) assert.ok(!Object.hasOwn(projectBook(ref,view),field));
 }
});
