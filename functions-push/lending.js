'use strict';
const {activeApproval}=require('./live-session');
const {guardRef,decodeGuard,encodeGuard,writeGuard}=require('./loan-guards');
const {createHash}=require('node:crypto');
const {reminderTime}=require('./borrowed-reminders');
const {notificationText,notificationProfile}=require('./alert-channels');
const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const lockId=(owner,book)=>hash([owner,book]);
const safeId=x=>typeof x==='string'&&x.length>0&&x.length<=1500&&!x.includes('/')&&x!=='.'&&x!=='..'&&!/^__.*__$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const terminal=new Set(['returned','declined','cancelled','expired']);
const isPhysicalOwned=b=>b?.owned===true&&b.borrowed!==true&&!/audio|ebook|e-book|kindle|digital/i.test(b.format||'');
const canLend=b=>isPhysicalOwned(b)&&b.lendable===true&&typeof b.title==='string'&&b.title.trim().length>0;
const shared=(r,owner,borrower)=>r?.status==='accepted'&&r.ownerUid===owner&&r.guestUid===borrower&&r.borrowingAllowed===true&&r.collections?.includes('owned');
const copyText=(s,n)=>typeof s==='string'?s.slice(0,n):'';
const snapshot=b=>({title:copyText(b.title,300),author:copyText(b.author,300),isbn:copyText(b.isbn,40),format:copyText(b.format,80)});
const dayInZone=(stamp,zone)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(stamp).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
function nextDay(date){return new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10)}
function dueInfo(data,stamp,fail){
 const date=data.dueDate||'',zone=data.dueZone||'UTC';
 if(!date)return {dueDate:'',dueZone:'',dueAt:null,overdueAt:null};
 if(typeof zone!=='string'||zone.length>100||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))fail('invalid-argument','Enter a valid return date.');
 const dueAt=reminderTime({borrowed:true,returnDueDate:date,returnDueZone:zone});
 if(!Number.isFinite(dueAt))fail('invalid-argument','Enter a valid return date and time zone.');
 if(date<dayInZone(stamp,zone)||dueAt>stamp+366*86400000*5)fail('invalid-argument','Choose a return date from today through the next five years.');
 return {dueDate:date,dueZone:zone,dueAt,overdueAt:reminderTime({borrowed:true,returnDueDate:nextDay(date),returnDueZone:zone})};
}
function projectLoan(id,r,uid,stamp){
 const owner=r.ownerUid===uid;
 return {id,revision:r.revision,direction:owner?'lending':'borrowing',bookId:r.bookId,book:r.book,otherEmail:owner?r.borrowerEmail:r.ownerEmail,libraryName:r.libraryName,status:r.status==='requested'&&r.expiresAt<=stamp?'expired':r.status,requestedAt:r.requestedAt,approvedAt:r.approvedAt||0,handedOverAt:r.handedOverAt||0,returnedAt:r.returnedAt||0,updatedAt:r.updatedAt,dueDate:r.dueDate||'',dueZone:r.dueZone||'',overdue:!!(r.status==='active'&&r.dueDate&&dayInZone(stamp,r.dueZone||'UTC')>r.dueDate)};
}
function lendingService({db,HttpsError,project,readSubscriptionAccess,now=Date.now,documentId=()=> '__name__'}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const hasLendingAccess=async(uid,tx)=>{
  // Device-only sandbox Premium is not authorization to access live books.
  const access=await readSubscriptionAccess?.(uid,tx);
  return access?.canUseWeb===true&&access.premiumFeatures?.includes('borrowingAndLending')===true;
 };
 const loans=db.collection('libraryLoansV1'),locks=db.collection('libraryLoanLocksV1'),jobs=db.collection('libraryLoanWorkV1');
 const approval=uid=>db.doc('approvedUsers/'+uid),connection=id=>db.doc('libraryConnectionsV1/'+id),book=(uid,id)=>db.doc('users/'+uid+'/books/'+id);
 const job=(tx,id,r,kind,recipient,dueAt,expected,immediate=false)=>tx.set(jobs.doc(hash([id,kind,recipient,expected])),{loanId:id,kind,recipient,dueAt,expected,...(immediate?{immediate:true,transition:r.status}: {})});
 const alert=(tx,id,r,kind,recipient,stamp)=>job(tx,id,r,kind,recipient,stamp,r.revision,true);
 const dueJobs=(tx,id,r)=>{if(!r.dueDate)return;for(const uid of [r.borrowerUid,r.ownerUid]){
   job(tx,id,r,'loanDue',uid,r.dueAt,r.dueDate+'|'+r.dueZone+'|'+r.dueRevision);
   job(tx,id,r,'loanOverdue',uid,r.overdueAt,r.dueDate+'|'+r.dueZone+'|'+r.dueRevision);
 }};
 // Read before beginning transaction writes; never clear a later reservation.
 async function prepareRelease(tx,lock,row,id){
  if(lock.data()?.loanId!==id)return ()=>{};
  const ref=guardRef(db,row.ownerUid),entries=decodeGuard(await tx.get(ref));
  const current=entries.get(row.bookId);
  if(current!==undefined&&current!==id)fail('failed-precondition','Reservation index needs reconciliation.');
  if(current===id)entries.delete(row.bookId);
  return ()=>{tx.delete(lock.ref);if(current===id)writeGuard(tx,ref,entries)};
 }
 async function callable(request){
  if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.');
  const uid=request.auth?.uid,email=String(request.auth?.token?.email||'').trim().toLowerCase(),d=request.data||{},stamp=now();
  if(!safeId(uid)||request.auth?.token?.email_verified!==true||!email)fail('permission-denied','Verified approved account required.');
  if(d.action==='loanBookStatus'||d.action==='loanBooksStatus'){
   const batch=d.action==='loanBooksStatus',ids=batch?d.bookIds:[d.bookId];
   if(!Array.isArray(ids)||!ids.length||ids.length>50||!ids.every(safeId)||new Set(ids).size!==ids.length||
      Object.keys(d).some(k=>!['action',batch?'bookIds':'bookId'].includes(k)))fail('invalid-argument','Invalid copies.');
   return db.runTransaction(async tx=>{
    const access=await tx.get(approval(uid));
    if(!activeApproval(access.data()))fail('permission-denied','Account unavailable.');
    // One current approval read for the batch; all locks are derived from
    // the authenticated owner, not an externally supplied library selector.
    const statuses=await Promise.all(ids.map(async bookId=>{
     const lock=await tx.get(locks.doc(lockId(uid,bookId)));
     if(!lock.exists)return {bookId,open:false};
     const loanId=lock.data()?.loanId;
     if(!hex(loanId))fail('failed-precondition','Loan status unavailable.');
     const row=(await tx.get(loans.doc(loanId))).data();
     if(!row||row.ownerUid!==uid||row.bookId!==bookId)fail('failed-precondition','Loan status unavailable.');
     return {bookId,open:!terminal.has(row.status)&&!(row.status==='requested'&&row.expiresAt<=stamp),status:row.status};
    }));
    if(batch)return {statuses:statuses.map(({bookId,open})=>({bookId,open}))};
    const {bookId,...status}=statuses[0];return status;
   });
  }
  if(!activeApproval((await approval(uid).get()).data()))fail('permission-denied','Verified approved account required.');
  if(d.action==='loanClearHistory'){
   const directions=d.direction==='both'?['borrowing','lending']:['borrowing','lending'].includes(d.direction)?[d.direction]:[];
   if(!directions.length)fail('invalid-argument','Invalid history scope.');
   const history=db.doc('libraryLoanHistoryV1/'+uid);
   await db.runTransaction(async tx=>{const [grant,previous]=await Promise.all([tx.get(approval(uid)),tx.get(history)]);if(!activeApproval(grant.data())||!await hasLendingAccess(uid,tx))fail('permission-denied','History requires Premium.');const row=previous.data()||{};for(const direction of directions)row[direction]=Math.max(row[direction]||0,stamp);tx.set(history,row)});return {status:'cleared'};
  }
  if(d.action==='loanGet'){
   if(!hex(d.id))fail('invalid-argument','Invalid loan.');
   const r=(await loans.doc(d.id).get()).data();
   if(!r||![r.ownerUid,r.borrowerUid].includes(uid))fail('permission-denied','Loan unavailable.');
   const loan=projectLoan(d.id,r,uid,stamp);
   if(terminal.has(loan.status)){
    if(!await hasLendingAccess(uid))fail('permission-denied','Loan history requires Premium.');
    const cleared=(await db.doc('libraryLoanHistoryV1/'+uid).get()).data()?.[loan.direction]||0;
    if(cleared&&Math.max(loan.updatedAt||0,loan.status==='expired'?r.expiresAt||0:0)<=cleared)
     fail('permission-denied','Loan unavailable.');
   }
   return {loan};
  }
  if(d.action==='loanList'){
   const field=d.direction==='lending'?'ownerUid':d.direction==='borrowing'?'borrowerUid':null;
   if(!field||(d.after&&!hex(d.after)))fail('invalid-argument','Invalid loan list.');
   let query=loans.where(field,'==',uid).orderBy(documentId());
   if(d.after)query=query.startAfter(d.after);
   const [page,history,showHistory]=await Promise.all([
    query.limit(51).get(),db.doc('libraryLoanHistoryV1/'+uid).get(),hasLendingAccess(uid)
   ]);
   const rows=page.docs.slice(0,50),cutoff=history.data()?.[d.direction]||0;
   const visible=rows.map(x=>projectLoan(x.id,x.data(),uid,stamp)).filter((loan,i)=>{
    if(!terminal.has(loan.status))return true;
    const ended=Math.max(loan.updatedAt||0,loan.status==='expired'?rows[i].data().expiresAt||0:0);
    return showHistory&&(!cutoff||ended>cutoff);
   });
   // Preserve the cursor even when hidden or cleared history fills a page.
   return {loans:visible,next:page.docs.length>50?rows.at(-1).id:''};
  }
  if(d.action==='loanRequest'){
   if(!hex(d.connectionId)||!safeId(d.bookId)||typeof d.requestId!=='string'||!/^[a-zA-Z0-9-]{12,80}$/.test(d.requestId))fail('invalid-argument','Invalid borrow request.');
   const id=hash([uid,d.requestId]),ref=loans.doc(id),conn=connection(d.connectionId);
   return db.runTransaction(async tx=>{
    const [access,prior,c]=await Promise.all([tx.get(approval(uid)),tx.get(ref),tx.get(conn)]);
    if(!activeApproval(access.data()))fail('permission-denied','Account unavailable.');
    if(prior.exists){const r=prior.data();if(r.borrowerUid!==uid||r.connectionId!==d.connectionId||r.bookId!==d.bookId)fail('invalid-argument','Request identifier already used.');return {id,status:r.status}}
    const rel=c.data(),owner=rel?.ownerUid;
    if(!safeId(owner)||owner===uid||!shared(rel,owner,uid))fail('permission-denied','This library owner has not enabled borrowing for your connection.');
    const lockRef=locks.doc(lockId(owner,d.bookId)),quota=db.doc('libraryLoanLimitsV1/'+hash([uid,new Date(stamp).toISOString().slice(0,10)]));
    const guard=guardRef(db,owner);
    const [ownerGrant,copy,lock,budget,guardSnapshot]=await Promise.all([tx.get(approval(owner)),tx.get(book(owner,d.bookId)),tx.get(lockRef),tx.get(quota),tx.get(guard)]);
    if(!await hasLendingAccess(uid,tx)||!await hasLendingAccess(owner,tx))fail('permission-denied','Borrowing and lending requires Premium for both accounts.');
    if(!activeApproval(ownerGrant.data())||!canLend(copy.data()))fail('failed-precondition','This physical copy is not available for lending.');
    if((budget.data()?.count||0)>=20)fail('resource-exhausted','Daily borrowing request limit reached.');
    const entries=decodeGuard(guardSnapshot),current=entries.get(d.bookId);
    if(current!==undefined&&(!lock.exists||current!==lock.data()?.loanId))fail('failed-precondition','Reservation index needs reconciliation.');
    let stale=null;
    if(lock.exists){
      const oldId=lock.data().loanId;if(!hex(oldId))fail('failed-precondition','Copy is already reserved.');
      const old=await tx.get(loans.doc(oldId)),row=old.data();
      if(!row||row.ownerUid!==owner||row.bookId!==d.bookId)fail('failed-precondition','Copy is already reserved.');
      if(row.status==='requested'&&row.expiresAt<=stamp)stale={ref:old.ref,row};
      else if(!terminal.has(row.status))fail('failed-precondition','This copy already has a request or an active loan.');
    }
    const r={ownerUid:owner,borrowerUid:uid,ownerEmail:copyText(rel.ownerEmail,254),borrowerEmail:email,connectionId:d.connectionId,bookId:d.bookId,book:snapshot(copy.data()),libraryName:copyText(rel.libraryName,100),status:'requested',requestedAt:stamp,updatedAt:stamp,expiresAt:stamp+7*86400000,revision:1,dueRevision:0,dueDate:'',dueZone:''};
    entries.set(d.bookId,id);const guardRecord=encodeGuard(entries);
    if(stale)tx.set(stale.ref,{...stale.row,status:'expired',updatedAt:stamp,revision:stale.row.revision+1});
    tx.set(ref,r);tx.set(lockRef,{loanId:id});tx.set(guard,guardRecord);tx.set(quota,{count:(budget.data()?.count||0)+1,updatedAt:stamp});
    alert(tx,id,r,'loanRequest',owner,stamp);job(tx,id,r,'expireRequest','',r.expiresAt,r.revision);
    return {id,status:'requested'};
   });
  }
  if(!['loanApprove','loanDecline','loanCancel','loanHandover','loanReturnRequest','loanConfirmReturn','loanChangeDue'].includes(d.action)||!hex(d.id))fail('invalid-argument','Invalid loan action.');
  const ref=loans.doc(d.id);
  return db.runTransaction(async tx=>{
   const [access,snap]=await Promise.all([tx.get(approval(uid)),tx.get(ref)]),r=snap.data();
   if(!activeApproval(access.data())||!r||![r.ownerUid,r.borrowerUid].includes(uid))fail('permission-denied','Loan unavailable.');
   const owner=r.ownerUid===uid,other=owner?r.borrowerUid:r.ownerUid;
   if(!Number.isInteger(d.revision)||d.revision!==r.revision)fail('aborted','This loan changed. Refresh the list.');
   if(terminal.has(r.status))fail('failed-precondition','This loan is closed.');
   const lock=await tx.get(locks.doc(lockId(r.ownerUid,r.bookId)));
   if(lock.data()?.loanId!==d.id)fail('failed-precondition','This loan no longer reserves the copy.');
   let next={...r,updatedAt:stamp,revision:r.revision+1};
   if(r.status==='requested'&&r.expiresAt<=stamp){
    const release=await prepareRelease(tx,lock,r,d.id);
    tx.set(ref,{...next,status:'expired'});release();return {status:'expired'};
   }
   if(['loanApprove','loanHandover','loanChangeDue'].includes(d.action)&&
    (!await hasLendingAccess(uid,tx)||!await hasLendingAccess(other,tx))){
    fail('permission-denied','Borrowing and lending requires Premium for both accounts.');
   }
   if(d.action==='loanApprove'||d.action==='loanHandover'){
    if(!owner||r.status!==(d.action==='loanApprove'?'requested':'approved'))fail('permission-denied','Only the lender can approve or confirm handover at this stage.');
    const [rel,otherGrant,copy]=await Promise.all([tx.get(connection(r.connectionId)),tx.get(approval(r.borrowerUid)),tx.get(book(r.ownerUid,r.bookId))]);
    if(!shared(rel.data(),r.ownerUid,r.borrowerUid)||!activeApproval(otherGrant.data())||!(d.action==='loanApprove'?canLend(copy.data()):isPhysicalOwned(copy.data())))fail('failed-precondition','Sharing or the physical copy is no longer available. Cancel the request.');
    if(d.action==='loanApprove')next={...next,status:'approved',approvedAt:stamp};
    else next={...next,status:'active',handedOverAt:stamp,...dueInfo(d,stamp,fail),dueRevision:r.dueRevision+1};
   }else if(d.action==='loanDecline'){
    if(!owner||r.status!=='requested')fail('permission-denied','Only the lender can decline a pending request.');
    next.status='declined';
   }else if(d.action==='loanCancel'){
    if(!['requested','approved'].includes(r.status))fail('failed-precondition','An active loan must be returned, not cancelled.');
    next.status='cancelled';
   }else if(d.action==='loanReturnRequest'){
    if(owner||r.status!=='active')fail('permission-denied','Only the borrower can report a return.');
    next.status='returnPending';next.returnReportedAt=stamp;
   }else if(d.action==='loanConfirmReturn'){
    if(!owner||!['active','returnPending'].includes(r.status))fail('permission-denied','Only the lender can confirm receipt.');
    next.status='returned';next.returnedAt=stamp;
   }else if(d.action==='loanChangeDue'){
    if(!owner||r.status!=='active')fail('permission-denied','Only the lender can change the return date of an active loan.');
    const due=dueInfo(d,stamp,fail);if(due.dueDate===r.dueDate&&due.dueZone===r.dueZone)return {status:r.status};
    next={...next,...due,dueRevision:r.dueRevision+1};
   }
   const release=terminal.has(next.status)?await prepareRelease(tx,lock,r,d.id):()=>{};
   tx.set(ref,next);release();
   alert(tx,d.id,next,'loanChanged',other,stamp);
   if(['loanHandover','loanChangeDue'].includes(d.action))dueJobs(tx,d.id,next);
   return {status:next.status};
  });
 }
 async function dispatchJob(item,deliverAlert){
  if(project()!=='thousandth-chapter-dev')return;
  const stamp=now(),j=item.data();if(!j||j.dueAt>stamp)return;
  const ref=loans.doc(j.loanId);
    if(j.kind==='expireRequest'){
     await db.runTransaction(async tx=>{
      const [fresh,snap]=await Promise.all([tx.get(item.ref),tx.get(ref)]),r=snap.data();
      if(!fresh.exists)return;
      if(r?.status==='requested'&&r.expiresAt<=stamp){const lock=await tx.get(locks.doc(lockId(r.ownerUid,r.bookId)));const release=await prepareRelease(tx,lock,r,j.loanId);tx.set(ref,{...r,status:'expired',updatedAt:stamp,revision:r.revision+1});release()}
      tx.delete(item.ref);
     });return;
    }
    const r=(await ref.get()).data();
    const participant=r&&[r.ownerUid,r.borrowerUid].includes(j.recipient);
    const isReminder=['loanDue','loanOverdue'].includes(j.kind);
    const lifecycle=['loanRequest','loanChanged'].includes(j.kind);
    // New jobs record an authorized immutable transition, not a snapshot of the latest status.
    // Do not replay old lifecycle work after a day; reminders still require the current due revision.
    const valid=participant&&(isReminder?r.status==='active'&&r.dueDate&&j.expected===r.dueDate+'|'+r.dueZone+'|'+r.dueRevision:lifecycle&& (j.immediate===true?stamp-j.dueAt<86400000&&Number.isInteger(j.expected)&&j.expected<=r.revision&&(j.kind!=='loanRequest'||j.recipient===r.ownerUid):j.kind==='loanRequest'?r.status==='requested'&&r.expiresAt>stamp&&j.recipient===r.ownerUid:r.revision===j.expected));
    if(valid){
     const other=j.recipient===r.ownerUid?r.borrowerUid:r.ownerUid,name=await notificationProfile(db,other),title=notificationText(r.book?.title),direction=j.recipient===r.ownerUid?'lending':'borrowing';
     const changes={approved:'approved the request for',declined:'declined the request for',active:'confirmed the handover of',returnPending:'reported the return of',returned:'confirmed the return of',cancelled:'cancelled the request for'};
     // New jobs capture the original transition; old queued jobs must not describe a later transition.
     const transition=j.transition||(j.expected===r.revision?r.status:'');
     const bookLabel=title?'“'+title+'”':'a book';
     const body=name?(j.kind==='loanRequest'?name+' requested to borrow '+bookLabel+'.':j.kind==='loanChanged'?name+' '+(changes[transition]||'updated the loan for')+' '+bookLabel+'.':bookLabel+' '+(j.kind==='loanDue'?'is due today':'is overdue')+' · '+name+'.'):undefined;
     await deliverAlert({uid:j.recipient,kind:j.kind,eventId:item.id,triggerAt:j.dueAt,body,route:{loanId:j.loanId,direction}});
    }
    await item.ref.delete();
 }
 async function immediateEvent(event,deliverAlert){
  if(project()!=='thousandth-chapter-dev')return;
  const item=event.data?.after;if(!item?.data()||(!item.data().immediate&&!(item.data().dueAt<=now()))||event.data.before?.exists)return;
  const current=await item.ref.get();if(current.exists)await dispatchJob(current,deliverAlert);
 }
 async function flush(deliverAlert){
  if(project()!=='thousandth-chapter-dev')return;
  const page=await jobs.where('dueAt','<=',now()).orderBy('dueAt').limit(100).get();let error;
  for(const item of page.docs){try{await dispatchJob(item,deliverAlert)}catch(e){error||=e}}
  if(error)throw error;
 }
 return {callable,flush,immediateEvent};
}
module.exports={lendingService,canLend,isPhysicalOwned,lockId,projectLoan,dueInfo};
