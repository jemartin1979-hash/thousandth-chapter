'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const {lendingService,canLend,lockId}=require('../functions-push/lending');
const {connectionHandler}=require('../functions/connections');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
let stamp=Date.parse('2026-12-08T15:00:00Z');
const conn='a'.repeat(64),conn2='b'.repeat(64),copy={title:'Example book',author:'Author',isbn:'9780306406157',owned:true,lendable:true,format:'Hardcover',notes:'private',signaturePhoto:'private'};
const rel={borrowingAllowed:true,ownerUid:'owner',guestUid:'reader',ownerEmail:'owner@example.org',recipientEmail:'reader@example.org',libraryName:'Owner Library',status:'accepted',collections:['owned']};
let statusReads=[];const state=new Map([['approvedUsers/owner',{enabled:true}],['approvedUsers/reader',{enabled:true}],['approvedUsers/other',{enabled:true}],['libraryConnectionsV1/'+conn,rel],['libraryConnectionsV1/'+conn2,{...rel,guestUid:'other'}],['users/owner/books/copy1',copy],['users/owner/books/digital',{...copy,format:'eBook'}],['users/owner/books/closed',{...copy,lendable:false}],['users/owner/books/borrowed',{...copy,borrowed:true}],['users/owner/preferences/library',{libraryName:'Owner Library'}]]);
const clone=x=>x===undefined?undefined:structuredClone(x);
function doc(path){return {path,id:path.split('/').at(-1),get:async()=>{statusReads.push(path);return snap(path)},delete:async()=>state.delete(path)}}
function snap(path){const value=clone(state.get(path));return {id:path.split('/').at(-1),ref:doc(path),exists:state.has(path),data:()=>clone(value)}}
function collection(path){
 function query(test=()=>true,limit=Infinity,after='',order='__name__'){
  const q={doc:id=>doc(path+'/'+id),where:(k,op,v)=>query((x,id)=>test(x,id)&&(typeof k==='function'?k(x):op==='=='?x[k]===v:x[k]<=v),limit,after,order),orderBy:k=>query(test,limit,after,k),startAfter:id=>query(test,limit,id,order),limit:n=>query(test,n,after,order),get:async()=>{const docs=[...state].filter(([key,v])=>key.startsWith(path+'/')&&key.slice(path.length+1).indexOf('/')<0&&key.slice(path.length+1)>after&&test(v,key.slice(path.length+1))).sort(([ka,a],[kb,b])=>order==='__name__'?ka.localeCompare(kb):a[order]-b[order]).slice(0,limit).map(([key])=>snap(key));return {docs,size:docs.length}}};return q;
 }return query();
}
let serial=Promise.resolve();
const db={doc,collection,runTransaction:cb=>{
 const result=serial.then(async()=>{let writing=false;const writes=[];const tx={get:r=>{if(writing)throw Error('Read after write');return r.get()},set:(r,v)=>{writing=true;writes.push(()=>state.set(r.path,clone(v)))},delete:r=>{writing=true;writes.push(()=>state.delete(r.path))}};const v=await cb(tx);writes.forEach(fn=>fn());return v});serial=result.catch(()=>{});return result;
}};
const service=lendingService({db,HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']}),now:()=>stamp});
const token=uid=>({uid,token:{email_verified:true,email:uid+'@example.org'}});
const call=(uid,data)=>service.callable({auth:token(uid),data});
const req=(uid,connectionId,bookId,requestId)=>call(uid,{action:'loanRequest',connectionId,bookId,requestId});
const row=id=>state.get('libraryLoansV1/'+id);
const act=(uid,id,action,extra={})=>call(uid,{action,id,revision:row(id).revision,...extra});
const list=(uid,direction)=>call(uid,{action:'loanList',direction});
state.set('users/owner/preferences/library',{libraryName:'Owner Library',userProfile:{firstName:'Owner',lastName:'Reader'}});
state.set('users/reader/preferences/library',{userProfile:{firstName:'Borrowing',lastName:'Reader'}});
const notices=[];
(async()=>{
 assert(canLend(copy));assert(!canLend({...copy,borrowed:true}));assert(!canLend({...copy,format:'Audiobook'}));
 const freeUser=lendingService({db,HttpsError,project:()=> 'thousandth-chapter-dev',now:()=>stamp,
  readSubscriptionAccess:async()=>({premiumFeatures:[]})});
 state.set('libraryConnectionsV1/'+conn,{...rel,borrowingAllowed:undefined});
 await assert.rejects(req('reader',conn,'copy1','request-reader-optin'),/not enabled borrowing/);
 state.set('libraryConnectionsV1/'+conn,rel);
 await assert.rejects(freeUser.callable({auth:token('reader'),data:{action:'loanRequest',connectionId:conn,bookId:'copy1',requestId:'request-reader-free'}}),/Premium/);
 for(const sandbox of ['owner','reader']){
  const gated=lendingService({db,HttpsError,project:()=> 'thousandth-chapter-dev',now:()=>stamp,
   readSubscriptionAccess:async uid=>({canUseWeb:uid!==sandbox,premiumFeatures:['borrowingAndLending']})});
  await assert.rejects(gated.callable({auth:token('reader'),data:{action:'loanRequest',connectionId:conn,bookId:'copy1',requestId:'request-reader-sandbox-'+sandbox}}),/Premium/);
 }
 await assert.rejects(req('other',conn,'copy1','request-other-001'),{code:'permission-denied'});
 await assert.rejects(req('reader',conn,'digital','request-digital-01'),{code:'failed-precondition'});
 await assert.rejects(req('reader',conn,'closed','request-closed-01'),{code:'failed-precondition'});
 await assert.rejects(req('reader',conn,'borrowed','request-borrowed-01'),{code:'failed-precondition'});
 const view=connectionHandler({db,Filter:{where:(k,op,v)=>x=>x[k]===v,or:(...f)=>x=>f.some(test=>test(x))},FieldPath:{documentId:()=> '__name__'},HttpsError,project:()=> 'thousandth-chapter-dev',readSubscriptionAccess:async()=>({canUseWeb:true,premiumFeatures:['connectedLibraries','borrowingAndLending']}),now:()=>stamp});
 const shared=()=>view({auth:token('reader'),data:{action:'view',id:conn}});
 let result=await shared(),offered=result.books.find(x=>x.loanBookId==='copy1');
 assert.equal(offered.loanAvailability,'available');assert(!('notes' in offered));assert(!('signaturePhoto' in offered));assert(!result.books.some(x=>x.loanBookId==='digital'||x.loanBookId==='closed'||x.loanBookId==='borrowed'));
 state.set('libraryConnectionsV1/'+conn,{...rel,collections:['wishlist']});
 await assert.rejects(req('reader',conn,'copy1','request-hidden-001'),{code:'permission-denied'});
 state.set('libraryConnectionsV1/'+conn,rel);
 const concurrent=await Promise.allSettled([req('reader',conn,'copy1','request-reader-001'),req('other',conn2,'copy1','request-other-002')]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 const {id}=concurrent[0].value;
 assert.deepEqual(state.get('loanGuardsV1/owner'),{version:1,locks:{copy1:id}},'same transaction reserves the owner book in the rules-visible index');
 assert.equal((await req('reader',conn,'copy1','request-reader-001')).id,id);
 assert.equal((await shared()).books.find(x=>x.loanBookId==='copy1').loanAvailability,'reserved');
 assert.equal((await list('other','lending')).loans.length,0);assert.equal((await list('other','borrowing')).loans.length,0);
 await assert.rejects(act('reader',id,'loanApprove'),{code:'permission-denied'});
 await assert.rejects(act('other',id,'loanApprove'),{code:'permission-denied'});
 assert.equal((await list('owner','lending')).loans[0].otherEmail,'reader@example.org');
 assert.equal((await list('reader','borrowing')).loans[0].otherEmail,'owner@example.org');
 assert.equal((await call('owner',{action:'loanBookStatus',bookId:'copy1'})).open,true);
 statusReads=[];assert.deepEqual(await call('owner',{action:'loanBooksStatus',bookIds:['copy1','closed','absent']}),{statuses:[{bookId:'copy1',open:true},{bookId:'closed',open:false},{bookId:'absent',open:false}]});
 assert.equal(statusReads.filter(x=>x==='approvedUsers/owner').length,1,'three statuses share one current approval document');
 assert.equal(statusReads.filter(x=>x.startsWith('libraryLoanLocksV1/')).length,3);
 assert.deepEqual(await call('reader',{action:'loanBooksStatus',bookIds:['copy1','closed']}),{statuses:[{bookId:'copy1',open:false},{bookId:'closed',open:false}]});
 for(const data of [{bookIds:['copy1'],ownerUid:'owner'},{bookIds:['copy1','copy1']},{bookIds:[]},{bookIds:Array.from({length:51},(_,i)=>'copy'+i)},{bookIds:['../bad']}])await assert.rejects(call('reader',{action:'loanBooksStatus',...data}),{code:'invalid-argument'});
 state.set('approvedUsers/owner',{enabled:true,deleting:true});statusReads=[];await assert.rejects(call('owner',{action:'loanBooksStatus',bookIds:['copy1']}),{code:'permission-denied'});assert(!statusReads.some(x=>x.startsWith('libraryLoanLocksV1/')));state.set('approvedUsers/owner',{enabled:true});
 const requestJob=[...state.keys()].find(k=>k.startsWith('libraryLoanWorkV1/')&&state.get(k).kind==='loanRequest');
 await service.immediateEvent({data:{before:{exists:false},after:snap(requestJob)}},async x=>notices.push(x));
 assert.equal(notices[0].uid,'owner');assert.equal(notices[0].kind,'loanRequest');assert.match(notices[0].body,/Borrowing Reader requested to borrow “Example book”/);assert.deepEqual(notices[0].route,{loanId:id,direction:'lending'});
 await service.immediateEvent({data:{before:{exists:false},after:{...snap(requestJob),data:()=>({immediate:true})}}},async x=>notices.push(x));assert.equal(notices.length,1);
 await act('owner',id,'loanApprove');
 await assert.rejects(call('owner',{action:'loanHandover',id,revision:1}),{code:'aborted'});
 await assert.rejects(act('owner',id,'loanHandover',{dueDate:'2026-02-30',dueZone:'America/Chicago'}),{code:'invalid-argument'});
 await act('owner',id,'loanHandover',{dueDate:'2026-12-10',dueZone:'America/Chicago'});
 assert.equal(row(id).status,'active');assert.equal(state.get('users/owner/books/copy1').owned,true);
 await assert.rejects(act('reader',id,'loanCancel'),{code:'failed-precondition'});
 await assert.rejects(act('reader',id,'loanConfirmReturn'),{code:'permission-denied'});
 await service.flush(async x=>notices.push(x));
 assert.equal(notices.filter(x=>x.kind==='loanChanged'&&x.uid==='reader').length,2,'both rapid approval and handover alerts survive');assert(notices.some(x=>x.uid==='reader'&&/approved the request/.test(x.body)));assert(notices.some(x=>x.uid==='reader'&&/confirmed the handover/.test(x.body)));
 stamp=Date.parse('2026-12-10T15:10:00Z');
 await service.flush(async x=>notices.push(x));assert.deepEqual(notices.filter(x=>x.kind==='loanDue').map(x=>x.uid).sort(),['owner','reader']);
 stamp=Date.parse('2026-12-11T15:10:00Z');
 await service.flush(async x=>notices.push(x));assert.deepEqual(notices.filter(x=>x.kind==='loanOverdue').map(x=>x.uid).sort(),['owner','reader']);
 assert.equal((await list('reader','borrowing')).loans[0].overdue,true);
 state.delete('libraryConnectionsV1/'+conn);
 await act('reader',id,'loanReturnRequest');await act('owner',id,'loanConfirmReturn');
 assert.equal(row(id).status,'returned');assert(!state.has('libraryLoanLocksV1/'+lockId('owner','copy1')));assert(!state.has('loanGuardsV1/owner'),'confirmed return releases index and lock together');
 assert.equal((await list('reader','borrowing')).loans[0].status,'returned');
 assert.equal((await freeUser.callable({auth:token('reader'),data:{action:'loanList',direction:'borrowing'}})).loans.length,0);
 await assert.rejects(freeUser.callable({auth:token('reader'),data:{action:'loanGet',id}}),/Premium/);
 await assert.rejects(freeUser.callable({auth:token('reader'),data:{action:'loanClearHistory',direction:'borrowing'}}),/Premium/);
 await call('reader',{action:'loanClearHistory',direction:'borrowing'});
 await assert.rejects(call('reader',{action:'loanGet',id}),/unavailable/);assert.equal((await list('reader','borrowing')).loans.length,0);assert.equal((await list('owner','lending')).loans[0].status,'returned');assert.equal(row(id).status,'returned');
 await service.flush(async x=>notices.push(x));assert.equal(notices.filter(x=>x.kind==='loanChanged'&&x.uid==='owner').length,1,'return request survives confirmation');assert.equal(notices.filter(x=>x.kind==='loanChanged'&&x.uid==='reader').length,3,'return confirmation reaches borrower');
 const r2=await req('other',conn2,'copy1','request-other-003');await act('owner',r2.id,'loanDecline');
 await service.flush(async x=>notices.push(x));assert.equal(notices.filter(x=>x.kind==='loanRequest'&&x.uid==='owner').length,2,'rapid decline preserves request alert');assert.equal(notices.filter(x=>x.kind==='loanChanged'&&x.uid==='other').length,1);
 const r3=await req('other',conn2,'copy1','request-other-004');stamp+=8*86400000;
 await service.flush(async x=>notices.push(x));assert.equal(row(r3.id).status,'expired');
 assert(!state.has('libraryLoanLocksV1/'+lockId('owner','copy1')));
 const r4=await req('other',conn2,'copy1','request-other-005');await call('owner',{action:'loanClearHistory',direction:'both'});assert((await list('owner','lending')).loans.some(r=>r.id===r4.id));stamp+=1;await act('other',r4.id,'loanCancel');assert((await list('owner','lending')).loans.some(r=>r.id===r4.id));
 assert.equal(row(r4.id).status,'cancelled');
 console.log('PASS: private shared lending eligibility, transactional reservation, authorized transitions, due and overdue alerts, disconnect-safe returns, and expiry');
})().catch(e=>{console.error(e);process.exitCode=1});
