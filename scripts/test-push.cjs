const assert=require('node:assert/strict');
const {disconnectKey}=require('../functions-push/connections');
const {pushService}=require('../functions-push/push');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const map=new Map(),sent=[];
const snapshot=(path)=>({id:path.split('/').pop(),ref:doc(path),exists:map.has(path),data:()=>map.get(path)});
function doc(path){return {id:path.split('/').pop(),path,get:async()=>snapshot(path)}}
const query=(prefix,key,value)=>({limit(){return this},get:async()=>({docs:[...map.keys()].filter(p=>p.startsWith(prefix+'/')&&map.get(p)[key]===value).map(snapshot)})});
const db={doc,collection:p=>({doc:id=>doc(p+'/'+id),where:(k,op,v)=>query(p,k,v)}),runTransaction:async fn=>fn({get:r=>r.get(),set:(r,d)=>map.set(r.path,d),delete:r=>map.delete(r.path)})};
let now=Date.now();
const {callable,event,bookEvent}=pushService({db,project:()=> 'thousandth-chapter-dev',HttpsError,now:()=>now,messaging:{send:async message=>sent.push(message)}});
const a='a'.repeat(80),b='b'.repeat(80),request=(uid,action,token,verified=true)=>({auth:{uid,token:{email_verified:verified}},data:{action,token,platform:'ios'}});
const call=(...args)=>callable(request(...args));
map.set('approvedUsers/a',{enabled:true});map.set('approvedUsers/b',{enabled:true});
(async()=>{
 await assert.rejects(call('a','register',a,false),{code:'permission-denied'});
 await assert.rejects(call('c','register',a),{code:'permission-denied'});
 await call('a','register',a);await call('b','register',b);
 await assert.rejects(call('b','test',a),{code:'failed-precondition'});
 await call('a','test',a);
 assert.equal(sent[0].token,a);assert.equal(sent[0].data.kind,'test');assert.equal(sent[0].android.priority,'high');assert.equal(sent[0].android.notification.channelId,'ttc_library_alerts');assert.equal(sent[0].apns.payload.aps.sound,'default');
 await assert.rejects(call('a','test',a),{code:'resource-exhausted'});
 await call('b','unregister',a);
 const row={status:'pending',ownerUid:'a',recipientUid:'b',createdAt:now,expiresAt:now+10000};
 map.set('libraryConnectionsV1/connection',row);
 const e={params:{id:'connection'},data:{before:{data:()=>undefined},after:{data:()=>row}}};
 await event(e);await event(e);assert.equal(sent.length,2);assert.equal(sent[1].token,b);assert.equal(sent[1].data.kind,'invitation');
 const accepted={...row,status:'accepted',guestUid:'b',acceptedAt:now+1};map.set('libraryConnectionsV1/connection',accepted);
 await event({params:e.params,data:{before:{data:()=>row},after:{data:()=>accepted}}});assert.equal(sent[2].token,a);
 const removed={params:e.params,data:{before:{data:()=>accepted},after:{data:()=>undefined}}};
 await event(removed);assert.equal(sent.length,3); // Ignore stale delete while access exists.
 map.delete('libraryConnectionsV1/connection');await event(removed);assert.equal(sent.length,3); // Legacy delete lacks actor: no misdirected alert.
 map.set('libraryDisconnectEventsV1/'+disconnectKey('connection',accepted),{action:'revoke',actorUid:'a',recipientUid:'b'});await event(removed);await event(removed);
 assert.equal(sent.length,4);assert.equal(sent[3].token,b);assert.equal(sent[3].data.kind,'revoked');
 assert.match(sent[3].notification.body,/access|Access/);
 await event({params:e.params,data:{before:{data:()=>row},after:{data:()=>undefined}}});
 assert.equal(sent.length,4); // Cancelled pending invitation is not revoked access.
 const left={...accepted,createdAt:now+2,acceptedAt:now+3};
 map.set('libraryDisconnectEventsV1/'+disconnectKey('connection',left),{action:'leave',actorUid:'b',recipientUid:'a'});
 const leaveEvent={params:e.params,data:{before:{data:()=>left},after:{data:()=>undefined}}};
 await event(leaveEvent);await event(leaveEvent);assert.equal(sent.length,5);assert.equal(sent[4].token,a);assert.equal(sent[4].data.kind,'disconnected');
 sent.pop(); // Keep existing book-event assertions unchanged.

 // Book-added events are scoped to the allowed lists, with one alert per recipient.
 const sharing={...accepted,collections:['tbr','wishlist']};map.set('libraryConnectionsV1/connection',sharing);
 const bookPath='users/a/books/book1';
 const bookChange=async(id,before,after,stamp=now+10)=>{
  if(after)map.set(bookPath,after);else map.delete(bookPath);
  await bookEvent({id,params:{uid:'a',bookId:'book1'},data:{before:{data:()=>before},after:{data:()=>after,updateTime:{toMillis:()=>stamp}}}});
 };
 await bookChange('private',undefined,{owned:true});assert.equal(sent.length,4);
 await bookChange('shared',{owned:true},{owned:true,tbr:true,wishlist:true});
 assert.equal(sent.length,5);assert.equal(sent[4].token,b);assert.equal(sent[4].data.kind,'bookAdded');
 await bookChange('shared',{owned:true},{owned:true,tbr:true,wishlist:true});assert.equal(sent.length,5);
 await bookChange('edit',{owned:true,tbr:true,wishlist:true},{owned:true,tbr:true,wishlist:true,title:'Changed'});assert.equal(sent.length,5);
 await bookChange('old-event',undefined,{tbr:true},now);assert.equal(sent.length,5);
 // Account choices apply to all recipient tokens. The actor's choices do not filter the guest.
 const prefs='users/b/preferences/notifications';
 map.set('users/a/preferences/notifications',{bookAdded:false});
 map.set(prefs,{bookAdded:false,invitation:false});
 await bookChange('muted',undefined,{tbr:true});assert.equal(sent.length,5);
 map.set(prefs,{bookAdded:true,invitation:false});
 await bookChange('muted',undefined,{tbr:true});assert.equal(sent.length,5); // Retry of muted event stays muted.
 const nextRow={...row,createdAt:now+400,expiresAt:now+10000};
 map.set('libraryConnectionsV1/another',nextRow);
 const nextInvite={params:{id:'another'},data:{before:{data:()=>undefined},after:{data:()=>nextRow}}};
 await event(nextInvite);assert.equal(sent.length,5);
 map.delete(prefs);await event(nextInvite);assert.equal(sent.length,5);
 await bookChange('enabled-again',undefined,{tbr:true});assert.equal(sent.pop().token,b);assert.equal(sent.length,5);
 map.set(prefs,{test:false,invitation:false,revoked:false,bookAdded:false}); // Explicit test remains per-device.
 map.delete('libraryConnectionsV1/connection');
 await bookChange('no-access',undefined,{tbr:true});assert.equal(sent.length,5);
 await call('a','unregister',a);now+=61000;
 await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('b','register',a);await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('a','unregister',a);await call('b','test',a);assert.equal(sent.at(-1).token,a);
 map.set('approvedUsers/b',{enabled:false});await assert.rejects(call('b','test',a),{code:'permission-denied'});await call('b','unregister',a);
 assert(sent.every(m=>!('email' in m.data)&&Object.keys(m.data).length===1));
 console.log('PASS: push approval, token ownership, test rate limit, invitation targeting, duplicate suppression, acceptance, revocation, shared-list additions and generic payloads');
})().catch(e=>{console.error(e);process.exitCode=1});
