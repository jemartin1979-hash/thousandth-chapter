const assert=require('node:assert/strict');
const {pushEvent,pushHandler}=require('./push');
const invite={status:'pending',recipientUid:'recipient',ownerUid:'owner',createdAt:123,recipientEmail:'secret@example.com',libraryName:'private'};
const payload=pushEvent(null,invite);
assert.equal(payload.uid,'recipient');assert.equal(payload.kind,'connection-invitation');assert(!JSON.stringify(payload).includes('secret@example.com'));assert(!JSON.stringify(payload).includes('private'));
assert.equal(pushEvent(invite,{...invite,delivery:{status:'sent'}}),null);
assert.equal(pushEvent(invite,{...invite,status:'accepted'}).uid,'owner');
assert.equal(pushEvent({...invite,status:'accepted'},{...invite,status:'accepted'}),null);
assert.equal(pushEvent(null,{...invite,recipientUid:''}),null);
const db={collection:()=>({})};class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const {register}=pushHandler({db,messaging:{},HttpsError,project:()=> 'thousandth-chapter-dev'});
(async()=>{await assert.rejects(register({data:{action:'register'}}),{code:'permission-denied'});await assert.rejects(register({auth:{uid:'u',token:{email_verified:true}},data:{action:'register',token:'bad'}}),{code:'invalid-argument'});console.log('PASS: push event recipient routing, no private details, suppression of duplicate event transitions, authenticated token registration')})().catch(e=>{console.error(e);process.exitCode=1});
