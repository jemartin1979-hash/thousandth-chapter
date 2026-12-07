'use strict';
const assert = require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {OWNER_UID}=require('../functions-push/beta-owner');
const {betaService}=require('../functions-push/beta');
const {claimTesterApproval}=require('../functions-push/claim-tester');
const {checkedPlatforms,instructions}=require('../functions/beta-email');
assert.equal(fs.readFileSync(path.join(__dirname,'../functions/beta-owner.js'),'utf8'),fs.readFileSync(path.join(__dirname,'../functions-push/beta-owner.js'),'utf8'));
const fail=(code,msg)=>{throw Object.assign(Error(msg),{code})};
const ownerEmail='jemartin1979@gmail.com', email='tester@example.com';
const users=new Map([[OWNER_UID,{uid:OWNER_UID,email:ownerEmail,emailVerified:true,tokensValidAfterTime:'2024-01-01T00:00:00Z'}],['tester',{uid:'tester',email,emailVerified:true}]]);
const auth={getUser:async uid=>users.get(uid),getUsers:async ids=>({users:ids.map(({uid})=>users.get(uid)).filter(Boolean)}),getUserByEmail:async email=>[...users.values()].find(u=>u.email===email)||fail('auth/user-not-found','missing')};
const rows=new Map([['approvedUsers/'+OWNER_UID,{enabled:true}],['invitations/'+email,{email,createdBy:OWNER_UID,status:'pending',platforms:['ios','android'],expiresAt:Date.now()+8e6}]]);
function ref(path){return {path,get:async()=>({id:path.split('/').at(-1),ref:ref(path),exists:rows.has(path),data:()=>rows.get(path)})}}
function collection(name){
 const query=(predicate=()=>true,cursor='',count=Infinity)=>({
   where:(field,op,value)=>query(v=>predicate(v)&&v[field]===value,cursor,count),
   orderBy:()=>query(predicate,cursor,count),startAfter:key=>query(predicate,key,count),limit:n=>query(predicate,cursor,n),
   get:async()=>{const docs=await Promise.all([...rows].filter(([p,v])=>p.startsWith(name+'/')&&p.slice(name.length+1)>cursor&&predicate(v))
       .sort(([a],[b])=>a.localeCompare(b)).slice(0,count).map(([p])=>ref(p).get()));return {docs,size:docs.length}}
 });
 return {doc:key=>ref(name+'/'+key),...query()};
}
const db={doc:ref,collection,runTransaction:async cb=>{
 const pending=[];
 const result=await cb({get:r=>r.get(),set:(r,data,options)=>pending.push(()=>rows.set(r.path,options?.merge?{...rows.get(r.path),...data}:data)),update:(r,data)=>pending.push(()=>rows.set(r.path,{...rows.get(r.path),...data}))});
 pending.forEach(f=>f());return result;
}};
const service=betaService({auth,db,fail,timestamp:()=>new Date(),documentId:()=> '__name__'});
const session={uid:OWNER_UID,token:{email_verified:true,email:ownerEmail,auth_time:1800000000}};
const call=(data,auth=session)=>service({auth,data});
(async()=>{
 await assert.rejects(call({action:'mode',mode:'open',previous:'invite'},{...session,uid:'other'}),{code:'permission-denied'});
 await assert.rejects(call({action:'mode',mode:'open',previous:'invite'},{...session,token:{...session.token,email_verified:false}}),{code:'permission-denied'});
 await assert.rejects(call({action:'mode',mode:'open',previous:'invite'},{...session,token:{...session.token,auth_time:1}}),{code:'permission-denied'});
 await call({action:'mode',mode:'closed',previous:'invite'});
 assert.equal(rows.get('invitations/'+email).status,'beta-paused');
 await assert.rejects(call({action:'approve',email}),{code:'failed-precondition'});
 await call({action:'mode',mode:'invite',previous:'closed'});
 assert.equal(rows.get('invitations/'+email).status,'pending');
 await call({action:'approve',email});
 assert.equal(rows.get('approvedUsers/tester').enabled,true);
 await call({action:'revoke',email});
 assert.equal(rows.get('approvedUsers/tester').enabled,false);
 await call({action:'approve',email});
 assert.equal(rows.get('approvedUsers/tester').enabled,true);
 await assert.rejects(call({action:'revoke',email:ownerEmail}),{code:'invalid-argument'});
 const openEmail='open@example.com';
 users.set('open',{uid:'open',email:openEmail,emailVerified:true});
 rows.set('approvedUsers/open',{enabled:true});
 const members=await call({action:'members'}), invites=await call({action:'list'});
 assert.equal(members.members.find(v=>v.uid==='open').email,openEmail);
 assert.equal(invites.entries.find(v=>v.email===email).status,'accepted');
 await call({action:'suspendMember',uid:'open',email:openEmail});
 assert.equal(rows.get('approvedUsers/open').enabled,false);
 assert.equal(rows.has('invitations/'+openEmail),false);
 await call({action:'restoreMember',uid:'open',email:openEmail});
 assert.equal(rows.get('approvedUsers/open').enabled,true);
 rows.set('approvedUsers/open',{enabled:false});
 await assert.rejects(call({action:'restoreMember',uid:'open',email:openEmail}),{code:'failed-precondition'});
 await assert.rejects(call({action:'suspendMember',uid:OWNER_UID,email:ownerEmail}),{code:'invalid-argument'});
 for(let i=0;i<58;++i)rows.set('approvedUsers/page-'+String(i).padStart(2,'0'),{enabled:true,email:'p'+i+'@example.com'});
 const first=await call({action:'members'}),second=await call({action:'members',after:first.next});
 assert.equal(first.members.length,50);assert.ok(second.members.length);assert.equal(second.next,'');
 assert.equal(new Set([...first.members,...second.members].map(x=>x.uid)).size,61);

 const newcomer = 'new@example.org';
 const tokenTime = 1800000000;
 const nativeUser = {uid:'new',email:newcomer,emailVerified:true,tokensValidAfterTime:'2024-01-01T00:00:00Z'};
 const newcomerSession = {uid:nativeUser.uid,token:{email:newcomer,email_verified:true,auth_time:tokenTime}};
 users.set(nativeUser.uid,nativeUser);
 const claim = (requestAuth=newcomerSession, data={}) => claimTesterApproval({auth:requestAuth,data},{
   db,auth,fail,timestamp:()=>new Date()
 });
 assert.equal((await claim(newcomerSession,{email,platform:'ios'})).status,'unlisted');
 assert(!rows.has('approvedUsers/new'));
 await assert.rejects(call({action:'approveTesterEmail',email:newcomer},newcomerSession),{code:'permission-denied'});
 await call({action:'approveTesterEmail',email:newcomer.toUpperCase()});
 assert(!rows.has('invitations/'+newcomer));
 assert(!rows.has('approvedUsers/new'));
 assert.equal((await claim({...newcomerSession,token:{...newcomerSession.token,email:'other@example.org'}})).status,'verify');
 assert.equal((await claim({...newcomerSession,token:{...newcomerSession.token,email_verified:false}})).status,'verify');
 await call({action:'removeTesterEmail',email:newcomer});
 assert.equal((await claim()).status,'unlisted');
 await call({action:'approveTesterEmail',email:newcomer});
 rows.set('appConfig/registration',{mode:'closed'});
 assert.equal((await claim()).status,'closed');
 rows.delete('appConfig/registration');
 assert.equal((await claim()).status,'accepted');
 assert.equal((await claim()).status,'accepted');
 assert.equal(rows.get('betaTesterRoster/'+newcomer).claimedUid,nativeUser.uid);
 assert.equal(rows.get('approvedUsers/new').enabled,true);
 await assert.rejects(call({action:'removeTesterEmail',email:newcomer}),{code:'failed-precondition'});
 await call({action:'suspendMember',uid:nativeUser.uid,email:newcomer});
 assert.equal((await claim()).status,'suspended');
 assert.equal(rows.get('approvedUsers/new').enabled,false);
 const legacyEmail = 'prior@example.org';
 const legacyUser = {...nativeUser,uid:'legacy',email:legacyEmail};
 users.set(legacyUser.uid,legacyUser);
 const legacySession = {uid:legacyUser.uid,token:{...newcomerSession.token,email:legacyEmail}};
 const legacyRef='invitations/'+legacyEmail;
 rows.set(legacyRef,{email:legacyEmail,createdBy:OWNER_UID,status:'pending',expiresAt:Date.now()-1});
 assert.equal((await claim(legacySession)).status,'unlisted');
 rows.get(legacyRef).expiresAt=Date.now()+60000;
 assert.equal((await claim(legacySession)).status,'accepted');
 assert.equal(rows.get(legacyRef).acceptedUid,legacyUser.uid);
 assert.equal(rows.get('approvedUsers/legacy').enabled,true);
 const applicantEmail='applicant@example.org', applicant={...nativeUser,uid:'applicant',email:applicantEmail};
 users.set(applicant.uid,applicant);
 const applicantSession={uid:applicant.uid,token:{...newcomerSession.token,email:applicantEmail}};
 assert.equal((await claim(applicantSession,{requestAccess:true})).status,'pending');
 assert.equal(rows.get('accessRequests/applicant').ownerAlertPending,true);
 assert.equal((await claim(applicantSession,{requestAccess:true})).status,'pending');
 assert(!rows.has('approvedUsers/applicant'));
 assert.equal((await call({action:'list'})).requests.some(v=>v.uid==='applicant'),true);
 await assert.rejects(call({action:'approve',email:applicantEmail,uid:'applicant'},applicantSession),{code:'permission-denied'});
 await call({action:'approve',email:applicantEmail,uid:'applicant'});
 assert.equal(rows.get('approvedUsers/applicant').enabled,true);
 assert.equal(rows.get('accessRequests/applicant').ownerAlertPending,false);
 const approvalEmails=[...rows].filter(([k,v])=>k.startsWith('adminEmailIssues/beta-approval-')&&v.email===applicantEmail);
 assert.equal(approvalEmails.length,1);
 assert.equal(approvalEmails[0][1].status,'pending');
 assert.equal((await claim(applicantSession,{requestAccess:true})).status,'accepted');
 assert.equal(require('../functions-push/alert-channels').channelChoices({},'testerRequest').push,true);
 assert.throws(()=>checkedPlatforms(['bogus'],fail),{code:'invalid-argument'});
 assert.match(instructions(['ios','android']),/TestFlight/);
 assert.match(instructions(['ios','android']),/play.google.com/);
 console.log('PASS: beta owner authorization, legacy invitation pause and restore, tester review, revocation and platform instructions');
})().catch(e=>{console.error(e);process.exitCode=1});
