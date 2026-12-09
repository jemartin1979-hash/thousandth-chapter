'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {connectionHandler}=require('./connections');
const rows=new Map(), messages=[];
const snapshot=path=>({exists:rows.has(path),data:()=>rows.get(path)});
const doc=path=>({path,get:async()=>snapshot(path)});
const transactions=async work=>work({
 get:async ref=>snapshot(ref.path),
 set:(ref,value)=>rows.set(ref.path,value),
 update:(ref,value)=>rows.set(ref.path,{...rows.get(ref.path),...value})
});
const db={doc,collection:name=>({doc:id=>doc(name+'/'+id)}),runTransaction:transactions};
const user={uid:'recipient',email:'recipient@example.test',emailVerified:true,disabled:false};
const source=fs.readFileSync(__dirname+'/index.js','utf8');
const moduleSource=source.slice(source.indexOf('const accountAlertText='),source.indexOf('exports.notifyAdminEmailLimit='));
let response;
const context=vm.createContext({
 exports:{},db,process:{env:{GCLOUD_PROJECT:'thousandth-chapter-dev'}},eventOptions:{},
 onDocumentWritten:(_,handler)=>handler,FieldValue:{serverTimestamp:()=>Date.now()},
 getAuth:()=>({getUser:async()=>user}),apiKey:{value:()=> 'test'},AbortSignal,
 APP_URL:'https://thousandth-chapter-dev.web.app/',
 fetch:async(url,options)=>{messages.push({url,key:options.headers['Idempotency-Key'],...JSON.parse(options.body)});return response}
});
vm.runInContext(moduleSource,context);
const issue='library-alert-'+'a'.repeat(64), path='adminEmailIssues/'+issue;
const choice='users/recipient/preferences/notifications';
const event=async(before,after)=>context.exports.notifyAdminIssue({params:{issue},data:{
 before:{data:()=>before},after:{data:()=>after}
}});
async function test(){
 const job={type:'libraryAlert',uid:user.uid,kind:'bookAdded',createdAt:Date.now(),attempt:0,
  count:2,status:'pending',nextAttempt:Date.now()+600000};
 rows.set(path,job);rows.set('approvedUsers/recipient',{enabled:true});
 rows.set(choice,{email_bookAdded:false});
 await event(null,job);
 assert.equal(rows.get(path).status,'skipped');assert.equal(messages.length,0);
 rows.set(choice,{email_bookAdded:true});
 rows.set(path,job);user.emailVerified=false;await event(null,job);
 assert.equal(rows.get(path).status,'skipped');assert.equal(messages.length,0);
 user.emailVerified=true;
 rows.set(path,{...job,uid:'recipient',email:'other@example.test',text:'External text'});
 response={ok:false,status:503};await event(null,job);
 assert.equal(rows.get(path).status,'pending');
 const retry={...rows.get(path),attempt:1};rows.set(path,retry);
 response={ok:true,status:200,json:async()=>({id:'mock-provider-id'})};
 await event(job,retry);await event(null,retry);
 assert.equal(messages.length,2);assert.equal(messages[0].key,messages[1].key);
 assert.deepEqual(messages[1].to,[user.email]);assert.match(messages[1].text,/2 books were added/);
 assert(!messages[1].text.includes('External text'));assert.equal(rows.get(path).status,'accepted');
 assert(!Object.hasOwn(rows.get(path),'nextAttempt'));
 rows.set(path,{...job,kind:'not-a-template'});await event(null,rows.get(path));assert.equal(messages.length,2);
 // A disabled invitation email must be skipped on the ordinary resend entry point,
 // even when the original sender requests it explicitly.
 const id='f'.repeat(64), conn='libraryConnectionsV1/'+id;
 rows.set(conn,{ownerUid:'sender',recipientUid:'recipient',status:'pending',expiresAt:Date.now()+50000});
 rows.set('approvedUsers/sender',{enabled:true});rows.set(choice,{email_invitation:false});
 let invited=0;
 class HttpsError extends Error {constructor(code,m){super(m);this.code=code}}
 const api=connectionHandler({db,HttpsError,project:()=> 'thousandth-chapter-dev',notify:async()=>{invited++;return 'sent'}});
 const result=await api({auth:{uid:'sender',token:{email_verified:true,email:'sender@example.test'}},data:{action:'resend',id}});
 assert.equal(result.emailStatus,'skipped');assert.equal(invited,0);
 rows.delete(choice);const defaultResult=await api({auth:{uid:'sender',token:{email_verified:true,email:'sender@example.test'}},data:{action:'resend',id}});assert.equal(defaultResult.emailStatus,'skipped');assert.equal(invited,0);
 console.log('PASS: optional mail resolves verified recipients, honors per-event opt-outs, retries idempotently, uses fixed content and respects invitation email settings.');
}
test().catch(error=>{console.error(error);process.exitCode=1});
