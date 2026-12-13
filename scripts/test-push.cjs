const assert=require('node:assert/strict');
const {disconnectKey}=require('../functions-push/connections');
const {pushService}=require('../functions-push/push');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
const map=new Map(),sent=[];
const queued=()=>[...map].filter(([path,job])=>path.startsWith('adminEmailIssues/library-alert-')&&job.status==='pending').map(([,job])=>job);
const snapshot=(path)=>({id:path.split('/').pop(),ref:doc(path),exists:map.has(path),data:()=>map.get(path)});
function doc(path){return {id:path.split('/').pop(),path,collection:key=>db.collection(path+'/'+key),get:async()=>snapshot(path)}}
const query=(prefix,key,op,value)=>({limit(){return this},get:async()=>({docs:[...map.keys()].filter(p=>p.slice(0,p.lastIndexOf('/'))===prefix&&(op==='<='?map.get(p)[key]<=value:map.get(p)[key]===value)).map(snapshot)})});
const db={doc,collection:p=>({doc:id=>doc(p+'/'+id),where:(k,op,v)=>query(p,k,op,v)}),runTransaction:async fn=>fn({get:r=>r.get(),set:(r,d)=>map.set(r.path,d),delete:r=>map.delete(r.path)})};
let now=Date.UTC(2026,0,1,12);
const {callable,event,bookEvent,flushDigests,deliverAlert}=pushService({db,project:()=> 'thousandth-chapter-dev',HttpsError,now:()=>now,messaging:{send:async message=>sent.push(message)}});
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
 map.set('users/a/preferences/library',{userProfile:{firstName:'Alice',lastName:'Reader'}});map.set('users/b/preferences/library',{userProfile:{firstName:'Bob',lastName:'Reader'}});
 const row={status:'pending',ownerUid:'a',recipientUid:'b',createdAt:now,expiresAt:now+10000,libraryName:'Alice’s Library'};
 map.set('libraryConnectionsV1/connection',row);
 const e={params:{id:'connection'},data:{before:{data:()=>undefined},after:{data:()=>row}}};
 await event(e);await event(e);assert.equal(sent.length,2);assert.equal(sent[1].token,b);assert.equal(sent[1].data.kind,'invitation');assert.match(sent[1].notification.body,/Alice Reader invited you/);assert.equal(sent[1].data.connectionId,'connection');assert.equal(sent[1].data.recipientUid,'b');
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
 const bookChange=async(id,before,after,stamp=now+10,bookId=id)=>{
  const bookPath='users/a/books/'+bookId;
  if(after)map.set(bookPath,after);else map.delete(bookPath);
  await bookEvent({id,params:{uid:'a',bookId},data:{before:{data:()=>before},after:{data:()=>after,updateTime:{toMillis:()=>stamp}}}});
 };
 const flush=async()=>{now+=600000;await flushDigests();};
 const prefs='users/b/preferences/notifications';
 map.set('users/a/preferences/notifications',{bookAdded:false});
 map.set(prefs,{email_bookAdded:true,bookAddedDigest:true});
 await bookChange('private',undefined,{owned:true});
 await bookChange('shared',undefined,{owned:true,tbr:true,wishlist:true});
 await bookChange('shared',undefined,{owned:true,tbr:true,wishlist:true});
 await bookChange('edit-shared-flags',{owned:true,tbr:true,wishlist:true},{owned:true,tbr:false,wishlist:true},now+10,'shared');
 await bookChange('edit-shared-flags-again',{owned:true,tbr:false,wishlist:true},{owned:true,tbr:true,wishlist:true},now+10,'shared');
 await bookChange('edit-to-shared',{owned:true},{owned:true,tbr:true},now+10,'private');
 await bookChange('edit-metadata',{owned:true,tbr:true,wishlist:true},{owned:true,tbr:true,wishlist:true,title:'New title',rating:5,notes:'Edited'},now+10,'shared');
 await bookChange('delete-shared',{owned:true,tbr:true,wishlist:true},undefined,now+10,'shared');
 await bookChange('recreate-shared',undefined,{owned:true,tbr:true,wishlist:true},now+10,'shared');
 await bookChange('second',undefined,{wishlist:true,title:'The Second Chapter'},now+10,'book2');
 await bookChange('edit',{tbr:true},{tbr:true,title:'Changed'});
 await bookChange('old-event',undefined,{tbr:true},now);
 assert.equal(sent.length,6,'Each shared book addition dispatches immediately, even before digest');
 await flush();await flushDigests();
 assert.equal(sent.length,6);assert.equal(sent.at(-1).token,b);assert.match(sent.at(-1).notification.body,/Alice Reader added “The Second Chapter” to Wishlist/);assert.equal(sent.at(-1).data.bookId,'book2');
 assert.equal(queued().length,1);assert.equal(queued()[0].count,2,'Only actual new book records enter the email digest');
 assert([...map].some(([path,row])=>path.startsWith('alertPushReceiptsV2/')&&row.outcome==='provider-accepted'));
 map.set(prefs,{bookAdded:false,invitation:false});
 await bookChange('muted',undefined,{tbr:true});
 map.set(prefs,{bookAdded:true,invitation:false});
 await bookChange('muted',undefined,{tbr:true});await flush();assert.equal(sent.length,6);
 const nextRow={...row,createdAt:now+400,expiresAt:now+10000};
 map.set('libraryConnectionsV1/another',nextRow);
 const nextInvite={params:{id:'another'},data:{before:{data:()=>undefined},after:{data:()=>nextRow}}};
 await event(nextInvite);map.delete(prefs);await event(nextInvite);assert.equal(sent.length,6);
 await bookChange('enabled-again',undefined,{tbr:true});await flush();assert.equal(sent.at(-1).token,b);
 let afterEnabled=sent.length;
 await bookChange('revoked-before-digest',undefined,{tbr:true});map.delete('libraryConnectionsV1/connection');
 await flush();assert.equal(sent.length,afterEnabled+1,'already dispatched before revocation');
 await bookChange('no-access',undefined,{tbr:true});await flush();assert.equal(sent.length,afterEnabled+1);
 afterEnabled=sent.length;
 // Preferences and deterministic event IDs apply independently to push and email.
 const uid='b',kind='readingGoal';
 map.set(prefs,{readingGoal:false});await deliverAlert({uid,kind,eventId:'goal-off'});assert.equal(sent.length,afterEnabled);
 map.set(prefs,{email_readingGoal:true,readingGoal:false});
 await deliverAlert({uid,kind,eventId:'goal-email'});await deliverAlert({uid,kind,eventId:'goal-email'});
 assert.equal(queued().length,2);assert.equal(sent.length,afterEnabled);
 map.set(prefs,{email_requiredUpdate:true,requiredUpdate:true});
 const currentToken='c'.repeat(80),unknownToken='d'.repeat(80);await callable({...request(uid,'register',b),data:{...request(uid,'register',b).data,version:'1.22.7',build:60}});await callable({...request(uid,'register',currentToken),data:{...request(uid,'register',currentToken).data,version:'1.22.8',build:61}});await call(uid,'register',unknownToken);
 await deliverAlert({uid,kind:'requiredUpdate',eventId:'v2-ios',emailEventId:'v2',platform:'ios',distribution:'ios',route:{releaseVersion:'1.22.8'}});
 await deliverAlert({uid,kind:'requiredUpdate',eventId:'v2-android',emailEventId:'v2',platform:'android',distribution:'androidPlay',route:{releaseVersion:'1.22.8'}});
 assert.equal(queued().length,3);assert.equal(sent.length,afterEnabled+1);assert.equal(sent.at(-1).token,b);assert.equal(sent.at(-1).data.releaseVersion,'1.22.8');await callable({...request(uid,'register',b),data:{...request(uid,'register',b).data,version:'1.22.8',build:61}});await deliverAlert({uid,kind:'requiredUpdate',eventId:'v2-ios',emailEventId:'v2',platform:'ios',distribution:'ios',route:{releaseVersion:'1.22.8'}});assert.equal(sent.length,afterEnabled+1);
 map.set(prefs,{email_bookAdded:true,bookAdded:false});
 map.set('libraryConnectionsV1/connection',sharing);
 const count=queued().length;
 await bookChange('mail-now',undefined,{tbr:true});
 await bookChange('mail-now',undefined,{tbr:true});
 assert.equal(queued().length,count+1,'one immediate email job without waiting for a timer');
 assert.equal(sent.length,afterEnabled+1,'email-only sharing does not push');
 await flush();assert.equal(queued().length,count+1);
 await call('a','unregister',a);now+=61000;
 await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('b','register',a);await assert.rejects(call('a','test',a),{code:'failed-precondition'});
 await call('a','unregister',a);await call('b','test',a);assert.equal(sent.at(-1).token,a);
 map.set('approvedUsers/b',{enabled:false});await assert.rejects(call('b','test',a),{code:'permission-denied'});await call('b','unregister',a);
 assert(sent.every(m=>Object.keys(m.data).every(k=>['kind','recipientUid','connectionId','bookId','loanId','direction','releaseVersion'].includes(k))&&typeof m.data.recipientUid==='string'&&!('email' in m.data)));
 console.log('PASS: push approval, token ownership, test rate limit, invitation targeting, duplicate suppression, acceptance, revocation, shared-list additions and generic payloads');
})().catch(e=>{console.error(e);process.exitCode=1});
