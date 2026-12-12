'use strict';
const assert=require('node:assert/strict');
const {profileConnections}=require('./connections');
const id='a'.repeat(64),key='libraryConnectionsV1/'+id;
const data=new Map([[key,{ownerUid:'owner',guestUid:'guest',status:'accepted',collections:['owned'],role:'viewer'}],['approvedUsers/owner',{enabled:true}],['approvedUsers/guest',{enabled:true}]]);
const doc=path=>({path,get:async()=>({data:()=>data.get(path)})});
const db={doc,collection:path=>({doc:id=>doc(path+'/'+id)}),runTransaction:async work=>{
 const changes=[];const tx={get:async ref=>({data:()=>data.get(ref.path)}),set:(ref,value)=>changes.push([ref.path,value])};
 const result=await work(tx);changes.forEach(([path,value])=>data.set(path,value));return result;
}};
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const handler=profileConnections({db,HttpsError,project:()=> 'thousandth-chapter-dev'});
const call=(uid,role)=>handler({auth:{uid,token:{email:uid+'@example.com',email_verified:true}},data:{action:'editRole',id,role}});
(async()=>{
 assert.equal((await call('owner','contributor')).role,'contributor');
 assert.equal(data.get(key).role,'contributor');
 await assert.rejects(call('guest','viewer'),{code:'permission-denied'});
 await assert.rejects(call('owner','admin'),{code:'invalid-argument'});
 assert.equal((await call('owner','viewer')).role,'viewer');
 data.set(key,{...data.get(key),status:'pending'});
 await assert.rejects(call('owner','contributor'),{code:'permission-denied'});
 data.set(key,{...data.get(key),status:'accepted'});
 data.set('approvedUsers/guest',{enabled:false});
 await assert.rejects(call('owner','contributor'),{code:'permission-denied'});
 data.set('approvedUsers/guest',{enabled:true});
 const sharing=(uid,action,fields={})=>handler({auth:{uid,token:{email:uid+'@example.com',email_verified:true}},data:{action,id,...fields}});
 assert.equal(data.get(key).borrowingAllowed,undefined);
 await assert.rejects(sharing('guest','editBorrowing',{allowed:true}),{code:'permission-denied'});
 await assert.rejects(sharing('owner','editBorrowing',{allowed:'true'}),{code:'invalid-argument'});
 assert.equal((await sharing('owner','editBorrowing',{allowed:true})).borrowingAllowed,true);
 assert.equal(data.get(key).role,'viewer');
 assert.equal((await sharing('owner','editBorrowing',{allowed:false})).borrowingAllowed,false);
 await sharing('owner','editBorrowing',{allowed:true});
 await sharing('owner','editCollections',{collections:['wishlist']});
 assert.equal(data.get(key).borrowingAllowed,false);
 await assert.rejects(sharing('owner','editBorrowing',{allowed:true}),{code:'failed-precondition'});
 console.log('PASS: owner controls contributor roles and opt-in borrowing independently');
})().catch(e=>{console.error(e);process.exitCode=1});
