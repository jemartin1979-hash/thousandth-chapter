const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const rows=new Map(), sent=[];
const ref=path=>({path});
const db={doc:ref,runTransaction:async cb=>{const writes=[];const tx={get:async r=>({data:()=>rows.get(r.path)}),set:(r,v,o)=>writes.push([r,v,o?.merge]),update:(r,v)=>writes.push([r,v,true])};const out=await cb(tx);for(const [r,v,merge] of writes){const old=rows.get(r.path)||{},next=merge?{...old}:{};for(const [k,val] of Object.entries(v))next[k]=val?.increment?((old[k]||0)+val.increment):val;rows.set(r.path,next)}return out}};
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code}}
const context={exports:{},process:{env:{GCLOUD_PROJECT:'thousandth-chapter-dev'}},fetch:async(url,opts)=>{sent.push(JSON.parse(opts.body));return {ok:true,json:async()=>({id:'test-id'})}},AbortSignal,require:n=>({
 'firebase-functions/v2/https':{onCall:(_,cb)=>cb,HttpsError},
 'firebase-functions/params':{defineSecret:()=>({value:()=> 'mock-key'})},
 'firebase-admin/auth':{getAuth:()=>({getUser:async uid=>({email:'owner@example.com',emailVerified:false}),getUserByEmail:async email=>{if(email==='missing@example.com')throw Error('missing');return {email}},generateEmailVerificationLink:async()=> 'https://example.com/verify',generatePasswordResetLink:async()=> 'https://example.com/reset'})},
 'firebase-admin/app':{initializeApp:()=>{}},
 'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{increment:n=>({increment:n}),serverTimestamp:()=>({timestamp:true})}},
 'node:crypto':require('node:crypto')
 }[n])};
vm.runInNewContext(fs.readFileSync(__dirname+'/index.js','utf8'),context);
const call=context.exports.sendInvitation, auth={uid:'u1',token:{email_verified:true,email:'owner@example.com'}}, email='test@example.com';
(async()=>{await assert.rejects(call({data:{email,action:'create'}}),{code:'permission-denied'});await assert.rejects(call({auth,data:{email,action:'create'}}),{code:'permission-denied'});rows.set('approvedUsers/u1',{enabled:true});assert.equal((await call({auth,data:{email,action:'create'}})).status,'sent');assert.equal(sent.length,1);assert.equal(rows.get('invitations/'+email).delivery.status,'sent');await assert.rejects(call({auth,data:{email,action:'resend'}}),{code:'resource-exhausted'});rows.set('approvedUsers/u2',{enabled:true});await assert.rejects(call({auth:{uid:'u2',token:{email_verified:true,email:'other@example.com'}},data:{email,action:'resend'}}),{code:'failed-precondition'});assert.equal(sent.length,1);assert.equal(sent[0].from,'The Thousandth Chapter <invitations@thethousandthchapter.com>');const account=context.exports.sendAccountEmail;await assert.rejects(account({data:{action:'verify',email}}),{code:'unauthenticated'});await account({auth,data:{action:'verify',email:'attacker@example.com'}});assert.equal(sent[1].to[0],'owner@example.com');assert.equal(sent[1].from,'The Thousandth Chapter <accounts@thethousandthchapter.com>');await assert.rejects(account({auth,data:{action:'verify'}}),{code:'resource-exhausted'});assert.equal((await account({data:{action:'reset',email:'missing@example.com'}})).status,'requested');assert.equal(sent.length,2);assert.equal((await account({data:{action:'reset',email}})).status,'requested');assert.equal(sent[2].to[0],email);console.log('Invitation and account email backend mock checks passed')})().catch(e=>{console.error(e);process.exitCode=1});
