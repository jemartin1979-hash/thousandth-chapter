const {inventory}=require('./inspect-library-coverage.cjs');
const {OWNER_UID}=require('../functions-push/beta-owner');
const assert=require('node:assert/strict');
const docs=[OWNER_UID,'blank','free','legacy','paid','claimed','withdrawn'].map(id=>({id,data:()=>({email:id+'@example.test'})}));
const db={
  collection(path){
    const all=path==='approvedUsers';
    if(!all)assert.match(path,/^users\/[^/]+\/books$/);
    return {
      where(...args){assert.deepEqual(args,['enabled','==',true]);return this},
      select(...args){assert.deepEqual(args,all?['email']:[]);return this},
      limit(n){assert.equal(n,all?201:1);return this},
      async get(){return all?{docs,size:docs.length}:{empty:path==='users/blank/books'}}
    };
  },
  doc(path){
    const [type,email]=path.split('/'),uid=email.split('@')[0];
    const data=type==='invitations'&&['legacy','withdrawn'].includes(uid)?
      {status:'accepted',createdBy:OWNER_UID,email,acceptedUid:uid}:
      type==='betaTesterRoster'&&['claimed','withdrawn'].includes(uid)?
        {status:uid==='claimed'?'claimed':'removed',email,claimedUid:uid,approvedBy:OWNER_UID}:null;
    return {async get(){return {exists:path==='subscriptionEntitlements/paid',data:()=>data}}};
  }
};
(async()=>{
  assert.deepEqual(await inventory(db),{approved:7,withBooks:6,withAccessRecord:1,withBooksNoRecord:5,
    ownerWithBooksNoRecord:1,rosterWithBooksNoRecord:2,otherWithBooksNoRecord:2});
  docs.length=0;
  await assert.rejects(inventory(db),/Unexpected/);
  console.log('PASS: aggregate coverage uses no book fields or writes');
})().catch(e=>{console.error(e);process.exitCode=1});
