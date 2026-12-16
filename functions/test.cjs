const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const rows=new Map(), sent=[];let verifiedMode=false;
const ref=path=>({path,get:async()=>({exists:rows.has(path),data:()=>rows.get(path)}),set:async(v,o)=>rows.set(path,o?.merge?{...rows.get(path),...v}:v)});
const db={doc:ref,collection:path=>({doc:id=>ref(path+'/'+id)}),runTransaction:async cb=>{const writes=[];const tx={get:async r=>({exists:rows.has(r.path),data:()=>rows.get(r.path)}),set:(r,v,o)=>writes.push([r,v,o?.merge]),update:(r,v)=>writes.push([r,v,true])};const out=await cb(tx);for(const [r,v,merge] of writes){const old=rows.get(r.path)||{},next=merge?{...old}:{};for(const [k,val] of Object.entries(v))next[k]=val?.increment?((old[k]||0)+val.increment):val;rows.set(r.path,next)}return out}};
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code}}
const context={exports:{},process:{env:{GCLOUD_PROJECT:'thousandth-chapter-dev'}},fetch:async(url,opts)=>{sent.push(JSON.parse(opts.body));return {ok:true,json:async()=>({id:'test-id'})}},AbortSignal,require:n=>({
 './community-catalog':require('./community-catalog'),
 './maintenance':require('./maintenance'),
 './subscription-access':require('./subscription-access'),
 './expired-library':require('./expired-library'),
 './free-scan-usage':require('./free-scan-usage'),
 './beta-owner':require('./beta-owner'),
 './beta-email':require('./beta-email'),
 'firebase-functions/v2/firestore':{onDocumentWritten:(_,cb)=>cb},
 'firebase-functions/v2/https':{onCall:(_,cb)=>cb,HttpsError},
 'firebase-functions/params':{defineSecret:()=>({value:()=> 'mock-key'})},
 'firebase-admin/auth':{getAuth:()=>({getUser:async uid=>uid===require('./beta-owner').OWNER_UID?{tokensValidAfterTime:'2025-01-01T00:00:00Z',email:'jemartin1979@gmail.com',emailVerified:true}:({email:'owner@example.com',emailVerified:uid!=='u1'||verifiedMode}),getUserByEmail:async email=>{if(email==='missing@example.com')throw Object.assign(Error('missing'),{code:'auth/user-not-found'});return {email}},generateEmailVerificationLink:async()=> 'https://example.com/verify',generatePasswordResetLink:async()=> 'https://example.com/reset'})},
 'firebase-admin/app':{initializeApp:()=>{}},
 'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{increment:n=>({increment:n}),serverTimestamp:()=>({timestamp:true})}},
 'node:crypto':require('node:crypto')
 }[n])};
vm.runInNewContext(fs.readFileSync(__dirname+'/index.js','utf8'),context);
const call=context.exports.sendInvitation, auth={uid:'u1',token:{email_verified:true,email:'owner@example.com'}}, email='test@example.com';
const ownerSession={uid:require('./beta-owner').OWNER_UID,token:{auth_time:1800000000,email_verified:true,email:'jemartin1979@gmail.com'}};
(async()=>{await assert.rejects(call({data:{email,action:'create'}}),{code:'permission-denied'});await assert.rejects(call({auth:ownerSession,data:{email,action:'create'}}),{code:'permission-denied'});rows.set('approvedUsers/u1',{enabled:true});await assert.rejects(call({auth,data:{email,action:'create'}}),{code:'permission-denied'});rows.set('approvedUsers/'+ownerSession.uid,{enabled:true});assert.equal((await call({auth:ownerSession,data:{email,action:'create'}})).status,'sent');assert.equal(sent.length,1);assert.equal(rows.get('invitations/'+email).delivery.status,'sent');await assert.rejects(call({auth:ownerSession,data:{email,action:'resend'}}),{code:'resource-exhausted'});rows.set('approvedUsers/u2',{enabled:true});await assert.rejects(call({auth:{uid:'u2',token:{email_verified:true,email:'other@example.com'}},data:{email,action:'resend'}}),{code:'permission-denied'});assert.equal(sent.length,1);assert.equal(sent[0].from,'The Thousandth Chapter <invitations@thethousandthchapter.com>');const account=context.exports.sendAccountEmail;await assert.rejects(account({data:{action:'verify',email}}),{code:'unauthenticated'});await account({auth,data:{action:'verify',email:'attacker@example.com'}});assert.equal(sent[1].to[0],'owner@example.com');assert.equal(sent[1].from,'The Thousandth Chapter <accounts@thethousandthchapter.com>');await assert.rejects(account({auth,data:{action:'verify'}}),{code:'resource-exhausted'});assert.equal((await account({data:{action:'reset',email:'missing@example.com'}})).status,'requested');assert.equal(sent.length,2);assert.equal((await account({data:{action:'reset',email}})).status,'requested');assert.equal(sent[2].to[0],email);verifiedMode=true;const event=(id,params,before,after)=>({id,params,data:{before:{data:()=>before},after:{data:()=>after}}});const req=event('request1',{uid:'u1'},undefined,{email:'owner@example.com',status:'pending'});await context.exports.notifyAccessRequest(req);await context.exports.notifyAccessRequest(req);assert.equal(sent.length,5);assert.match(sent[3].subject,/access request was received/);assert.equal(sent[4].to[0],'admin@thethousandthchapter.com');rows.set('accessRequests/u1',{status:'pending'});await context.exports.notifyAccountApproval(event('approval1',{uid:'u1'},undefined,{enabled:true,email:'owner@example.com'}));assert.equal(sent.length,6);assert.match(sent[5].subject,/account is approved/);await context.exports.notifyInvitationResponse(event('invite1',{email}, {status:'pending',createdBy:'u1'},{status:'accepted',createdBy:'u1'}));assert.equal(sent[6].from,'The Thousandth Chapter <notifications@thethousandthchapter.com>');assert.equal(sent.length,7);await context.exports.notifyInvitationResponse(event('invite2',{email},{status:'accepted',createdBy:'u1'},{status:'accepted',createdBy:'u1'}));assert.equal(sent.length,7);const issue=event('issue1',{issue:'provider-test'},undefined,{kind:'provider'});await context.exports.notifyAdminIssue(issue);await context.exports.notifyAdminIssue(issue);assert.equal(sent.length,8);assert.equal(sent[7].to[0],'admin@thethousandthchapter.com');await context.exports.notifyAdminEmailLimit(event('limit1',{id:'global-2026-12-05'},{count:79},{count:80}));assert.equal(sent.length,9);assert.match(sent[8].subject,/limit reached/);const feedback=context.exports.submitFeedback, report={category:'bug',message:'The barcode scanner stopped responding.',requestId:'feedback-test-001',version:'1.9.8',platform:'android-play',to:'attacker@example.com'};await assert.rejects(feedback({data:report}),{code:'permission-denied'});await assert.rejects(feedback({auth:{...auth,uid:'unapproved'},data:report}),{code:'permission-denied'});await assert.rejects(feedback({auth,data:{...report,category:'bad'}}),{code:'invalid-argument'});await assert.rejects(feedback({auth,data:{...report,message:'short'}}),{code:'invalid-argument'});assert.equal((await feedback({auth,data:report})).status,'sent');assert.equal(sent.length,10);assert.equal(sent[9].to[0],'admin@thethousandthchapter.com');assert.equal(sent[9].reply_to,'owner@example.com');assert.match(sent[9].text,/barcode scanner/);assert.equal((await feedback({auth,data:report})).status,'sent');assert.equal(sent.length,10);await feedback({auth,data:{...report,requestId:'feedback-test-002'}});await feedback({auth,data:{...report,requestId:'feedback-test-003'}});await assert.rejects(feedback({auth,data:{...report,requestId:'feedback-test-004'}}),{code:'resource-exhausted'});assert.equal(sent.length,12);console.log('All email, feedback and admin alert mock checks passed')})().catch(e=>{console.error(e);process.exitCode=1});

(async()=>{
 const session={uid:'free-scan-reader',token:{email_verified:true}};
 rows.set('approvedUsers/'+session.uid,{enabled:true});
 await assert.rejects(context.exports.getExpiredLibraryPage({auth:session,data:{purpose:'view',endedAtMs:1,plan:'annual'}}),{code:'permission-denied'});
 const receipt='a'.repeat(32);
 const read=()=>context.exports.getSubscriptionAccess({auth:session,data:{pendingScan:receipt}});
 assert.equal((await read()).savedIsbnScans,0);
 await context.exports.claimFreeIsbnScan({auth:session,data:{receipt}});
 const access=await read();
 assert.equal(access.savedIsbnScans,1);
 assert.equal(access.pendingScanClaimed,true);
 assert.equal(access.limits.books,20);
 assert.equal(access.limits.savedIsbnScans,5);
 console.log('PASS: registered subscription and scan callables share the authenticated Free usage record');
})().catch(error=>{console.error(error);process.exitCode=1});
