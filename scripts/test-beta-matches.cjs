'use strict';
const assert=require('node:assert/strict');
const owner=require('../functions-push/beta-owner');
Object.assign(owner,{OWNER_UID:'owner',OWNERS_EMAIL:e=>e==='owner@example.test'});
const {inspect,fingerprint}=require('./inspect-beta-matches.cjs');
const docs=['owner','accepted','claimed','unverified','revoked','withdrawn'].map(id=>({id,createTime:{toMillis:()=>1},data:()=>({email:id+'@example.test'})}));
const db={
  collection(name){assert.ok(['approvedUsers','billingPurchases'].includes(name));return {where(...args){this.uid=args[2];return this},select(){return this},limit(){return this},async get(){return name==='approvedUsers'?{docs}:{empty:this.uid!=='revoked'}}}},
  doc(path){
    const [kind,email]=path.split('/'), uid=email.split('@')[0];
    const data=kind==='betaTesterRoster' && ['claimed','withdrawn','unverified'].includes(uid)?
      {status:uid==='withdrawn'?'removed':'claimed',claimedUid:uid,email,approvedBy:'owner'}:
      kind==='invitations'?{email,createdBy:'owner',acceptedUid:uid,status:'accepted'}:null;
    return {async get(){return {exists:false,data:()=>data}}};
  }
};
(async()=>{
  assert.throws(()=>fingerprint(docs.slice(1)));
  assert.throws(()=>fingerprint([...docs.slice(1),{id:'replacement',createTime:{toMillis:()=>Date.now()+1e12}}]));
  const initial=await inspect(db,null);
  assert.equal(initial.verified,0);
  assert.equal(initial.claimed,2);
  const stats=await inspect(db,{getUser:async uid=>({uid,email:uid+'@example.test',emailVerified:uid!=='unverified'})});
  assert.deepEqual(stats,{cohort:fingerprint(docs.slice().reverse()),approved:6,owner:1,claimed:1,accepted:1,verified:3,existing:1,review:2,authChecked:true});
  console.log('PASS: roster checks separate verified identities, removed testers and previous grants');
})().catch(e=>{console.error(e);process.exitCode=1});
