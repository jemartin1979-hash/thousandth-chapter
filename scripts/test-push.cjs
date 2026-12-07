const assert=require('node:assert/strict');
const {pushService}=require('../functions-push/push');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const map=new Map(),sent=[];
const snapshot=(path)=>({id:path.split('/').pop(),ref:doc(path),exists:map.has(path),data:()=>map.get(path)});
function doc(path){return {id:path.split('/').pop(),path,get:async()=>snapshot(path)}}
const query=(prefix,key,value)=>({limit(){return this},get:async()=>({docs:[...map.keys()].filter(p=>p.startsWith(prefix+'/')&&map.get(p)[key]===value).map(snapshot)})});
const db={doc,collection:p=>({doc:id=>doc(p+'/'+id),where:(k,op,v)=>query(p,k,v)}),runTransaction:async fn=>fn({get:r=>r.get(),set:(r,d)=>map.set(r.path,d),delete:r=>map.delete(r.path)})};
let now=Date.now();
const {callable,event}=pushService({db,project:()=> 'thousandth-chapter-dev',HttpsError,now:()=>now,messaging:{send:async message=>sent.push(message)}});
const a='a'.repeat(80),b='b'.repeat(80),request=(uid,action,token,verified=true)=>({auth:{uid,token:{email_verified:verified}},data:{action,token,platform:'ios'}});
const call=(...args)=>callable(request(...args));
map.set('approvedUsers/a',{enabled:true});map.set('approvedUsers/b',{enabled:true});
(async()=>{
 await assert.rejects(call('a','register',a,false),{code:'permission-denied'});
 await assert.rejects(call('c','register',a),{code:'permission-denied'});
 await call('a','register',a);await call('b','register',b);
 await assert.rejects(call('b','test',a),{code:'failed-precondition'});
 await call('a','test',a);
 assert.equal(sent[0].token,a);assert.equal(sent[0].data.kind,'test');
 await assert.rejects(call('a','test',a),{code:'resource-exhausted'});
 await call('b','unregister',a);
 const row={status:'pending',ownerUid:'a',recipientUid:'b',createdAt:now,expiresAt:now+10000};
 map.set('libraryConnectionsV1/connection',row);
 const e={params:{id:'connection'},data:{before:{data:()=>undefined},after:{data:()=>row}}};
 await event(e);await event(e);assert.equal(sent.length,2);assert.equal(sent[1].token,b);assert.equal(sent[1].data.kind,'invitation');
 const accepted={...row,status:'accepted',acceptedAt:now+1};map.set('libraryConnectionsV1/connection',accepted);
 await event({params:e.params,data:{before:{data:()=>row},after:{data:()=>accepted}}});assert.equal(sent[2].token,a);
 await call('a','unregister',a);now+=61000;
 await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('b','register',a);await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('a','unregister',a);await call('b','test',a);assert.equal(sent.at(-1).token,a);
 map.set('approvedUsers/b',{enabled:false});await assert.rejects(call('b','test',a),{code:'permission-denied'});await call('b','unregister',a);
 assert(sent.every(m=>!('email' in m.data)&&Object.keys(m.data).length===1));
 console.log('PASS: push approval, token ownership, test rate limit, invitation targeting, duplicate suppression, acceptance, revocation and generic payloads');
})().catch(e=>{console.error(e);process.exitCode=1});
