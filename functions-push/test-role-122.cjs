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
 console.log('PASS: owner role grants only, viewer default and invalid/expired access rejected');
})().catch(e=>{console.error(e);process.exitCode=1});
