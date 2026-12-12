'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {inspect}=require('./check-testers.cjs');
const {OWNER_UID}=require('../functions-push/beta-owner');

function fixture(rows){
  const doc = data=>({exists:!!data,data:()=>data});
  const entries = Object.entries(rows);
  const db={
    collection(path){
      const users=path==='approvedUsers';
      if(!users) assert.match(path,/^users\/[^/]+\/books$/);
      return {
        where(...args){assert.deepEqual(args,['enabled','==',true]);return this},
        select(...fields){assert.deepEqual(fields,[]);return this},
        limit(n){assert.equal(n,users?201:1);return this},
        async get(){return users?{size:entries.length,docs:entries.map(([id])=>({id}))}:
          {empty:!rows[path.split('/')[1]].books}},
      };
    },
    doc(path){
      const [kind,id]=path.split('/'), uid=id.split('@')[0];
      const row=rows[uid];
      const data={
        subscriptionEntitlements:row.grant,
        invitations:row.invited?{email:id,createdBy:OWNER_UID,status:'accepted',acceptedUid:uid}:null,
        betaTesterRoster:row.status?{email:id,approvedBy:OWNER_UID,status:row.status,claimedUid:uid}:null,
      };
      assert.ok(Object.hasOwn(data,kind));
      return {async get(){return doc(data[kind])}};
    },
  };
  return [db,{async getUser(uid){return {uid,email:uid+'@example.test',emailVerified:true,disabled:!!rows[uid].disabled}}}];
}

test('read-only beta inventory respects withdrawn, legacy, inactive, owner and paid accounts',async()=>{
  const counts=await inspect(...fixture({
    [OWNER_UID]:{books:true}, claimed:{status:'claimed',books:true}, legacy:{invited:true},
    withdrawn:{status:'removed',invited:true,books:true}, disabled:{disabled:true,books:true},
    free:{}, already:{grant:{plan:'lifetime',store:'ttc-beta',source:'billing',environment:'production',revoked:false}},
    expired:{grant:{plan:'annual',paidThroughMs:1,store:'app-store',revoked:false,environment:'production'},invited:true},
  }));
  assert.deepEqual(counts,{approved:8,activeCloud:1,eligibleWithoutGrant:2,ownerWithoutGrant:1,
    needsReview:3,inactive:1,librariesWithoutAccess:4,eligibleLibraries:1});
});
test('missing or partial inventory never passes as complete',async()=>{
  await assert.rejects(inspect(...fixture({})),/size/);
  await assert.rejects(inspect(...fixture(Object.fromEntries(Array.from({length:201},(_,i)=>['u'+i,{}])))),/size/);
  const [db]=fixture({reader:{}});
  await assert.rejects(inspect(db,{getUser:async()=>{throw Error('unavailable')}}),/unavailable/);
});
