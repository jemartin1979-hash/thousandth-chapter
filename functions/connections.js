'use strict';
const {activeApproval}=require('./live-session');
const {createHash,randomUUID}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest('hex');
const SHARING_SCOPES=['owned','tbr','wishlist','recent','readHistory','readingStatus'];
const COLLECTIONS=['owned','tbr','wishlist'];
const loanLockId=(owner,id)=>digest(JSON.stringify([owner,id]));
const eligibleForLoan=(b,selected)=>selected.includes('owned')&&b?.owned===true&&b.borrowed!==true&&b.lendable===true&&typeof b.title==='string'&&b.title.trim()&&!/audio|ebook|e-book|kindle|digital/i.test(b.format||'');
const CONTRIBUTOR_FIELDS=['title','subtitle','author','publisher','published','pages','narrator','durationMinutes','genre','language','edition'];
const applicable=(book,k)=>/audio/i.test(book?.format||'')?k!=='pages':k!=='narrator'&&k!=='durationMinutes';
const publicRevision=b=>digest(JSON.stringify([b?.format??null,...CONTRIBUTOR_FIELDS.map(k=>applicable(b,k)?b?.[k]??null:null)]));
const FIELDS=['title','author','isbn','publisher','published','pages','narrator','durationMinutes','genre','series','boxedSet','volume','language','edition','format','description','owned','tbr','wishlist','signed','firstEdition','arc','cover','added','updatedAt','coverZoom','coverX','coverY'];
function projectBook(book,collections){
 const result={},held=book.owned===true&&!book.borrowed;
 // The owner's Currently Reading permission covers the badge, never
 // page positions, listening times, percentages or reading history.
 if(collections.includes('readingStatus')&&book.status==='Reading')result.sharedReading=true;
 for(const k of FIELDS){
  if(!applicable(book,k)||!held&&['signed','firstEdition','arc'].includes(k))continue;
  if(COLLECTIONS.includes(k)){if(collections.includes(k))result[k]=k==='owned'?held:book[k]===true;continue}
  const value=book[k];
  if(k==='cover'){
   if(typeof value!=='string'||!value)continue;
   if(value.length<=900000&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)){result[k]=value;continue}
   if(value.length<=2048)try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port)result[k]=url.href}catch{}
   continue;
  }
  if(typeof value==='string')result[k]=value.slice(0,k==='description'?3000:1000);
  else if(typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))result[k]=value;
 }
 return result;
}
function connectionHandler({db,Filter,FieldPath,HttpsError,project,notify,recipientAccount,readSubscriptionAccess,now=()=>Date.now()}){
 const error=(code,message)=>{throw new HttpsError(code,message)};
 const root=db.collection('libraryConnectionsV1');
 const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
 const emailAddress=email=>typeof email==='string'?email.trim().toLowerCase():'';
 const validEmail=email=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
 const approval=uid=>db.doc('approvedUsers/'+uid);
 const isApproved=async(tx,uid)=>activeApproval((await tx.get(approval(uid))).data());
 const hasPremium=async(uid,tx)=>{
  // Device-only sandbox Premium is not authorization to access live books.
  const access=await readSubscriptionAccess?.(uid,tx);
  return access?.canUseWeb===true&&access.premiumFeatures?.includes('connectedLibraries')===true;
 };
 const canConnect=async(tx,uid)=>await isApproved(tx,uid)&&await hasPremium(uid,tx);
 const cleanupActions=new Set(['decline','revoke','leave']);
 const visible=(row,uid,emailHash)=>row.ownerUid===uid||(row.status==='pending'&&row.recipientHash===emailHash&&(!row.recipientUid||row.recipientUid===uid))||(row.status==='accepted'&&row.guestUid===uid);
 const publicConnection=(id,row,uid)=>({id,direction:row.ownerUid===uid?'outgoing':'incoming',status:row.status,libraryName:row.libraryName,ownerEmail:row.ownerEmail,recipientEmail:row.ownerUid===uid?row.recipientEmail:undefined,collections:row.collections,expiresAt:row.status==='pending'?row.expiresAt:0,emailStatus:row.ownerUid===uid?row.delivery?.status||'not-sent':null});
 // Reserve the independent connection-mail budget before contacting the provider.
 // No email is sent inside a retryable transaction.
 async function sendEmail(ref,uid,stamp){
  if(!notify)return 'not-sent';
  const attempt=randomUUID(),day=new Date(stamp).toISOString().slice(0,10);
  const reserved=await db.runTransaction(async tx=>{
   const row=(await tx.get(ref)).data();
   if(!row||row.ownerUid!==uid||row.status!=='pending'||row.expiresAt<=stamp||!await canConnect(tx,uid))error('permission-denied','Invitation unavailable.');
   if(row.recipientUid){
    const choices=(await tx.get(db.doc('users/'+row.recipientUid+'/preferences/notifications'))).data();
    if(choices?.email_invitation!==true){
     tx.update(ref,{delivery:{status:'skipped',attempt,requestedAt:stamp}});
     return {skipped:true};
    }
   }
   const global=db.doc('invitationEmailLimits/connection-global-'+day),actor=db.doc('libraryConnectionMailLimits/user-'+digest(uid)+'-'+day),recipient=db.doc('libraryConnectionMailLimits/recipient-'+row.recipientHash);
   const [g,a,r]=await Promise.all([tx.get(global),tx.get(actor),tx.get(recipient)]);
   if((g.data()?.count||0)>=10||(a.data()?.count||0)>=10||(r.data()?.lastAt||0)+600000>stamp)return null;
   if(row.recipientUid&&!await canConnect(tx,row.recipientUid))return null;
   tx.set(global,{count:(g.data()?.count||0)+1,day},{merge:true});tx.set(actor,{count:(a.data()?.count||0)+1,day});tx.set(recipient,{lastAt:stamp});
   tx.update(ref,{delivery:{status:'sending',attempt,requestedAt:stamp}});
   return {email:row.recipientEmail,ownerEmail:row.ownerEmail,recipientUid:row.recipientUid};
  });
  if(!reserved)return 'limited';
  if(reserved.skipped)return 'skipped';
  let state='sending';
  try{state=await notify({...reserved,attempt});if(!['sent','failed','sending','skipped'].includes(state))state='sending'}catch{}
  await db.runTransaction(async tx=>{const row=(await tx.get(ref)).data();if(row?.delivery?.attempt===attempt)tx.update(ref,{delivery:{status:state,attempt,requestedAt:stamp,updatedAt:now()}})});
  return state;
 }
 return async request=>{
  if(project()!=='thousandth-chapter-dev')error('failed-precondition','Development project only.');
  const auth=request.auth,data=request.data||{},uid=auth?.uid,email=emailAddress(auth?.token?.email);
  if(!uid||auth.token.email_verified!==true||!validEmail(email))error('permission-denied','Sign in with a verified account.');
  if(!activeApproval((await approval(uid).get()).data()))error('permission-denied','This account cannot use Connected Libraries.');
  if(!cleanupActions.has(data.action)&&!await hasPremium(uid))error('permission-denied','Connected Libraries requires Premium.');
  const emailHash=digest(email),stamp=now();
  if(data.action==='invite'){
   const recipient=emailAddress(data.email),collections=SHARING_SCOPES.filter(k=>Array.isArray(data.collections)&&data.collections.includes(k));
   if(!validEmail(recipient)||recipient===email||!collections.length)error('invalid-argument','Enter another email address and select at least one collection.');
   const recipientUid=recipientAccount?await recipientAccount(recipient):'';
   if(recipientAccount&&!recipientUid)error('failed-precondition','The address must belong to a verified, approved member.');
   const id=digest(uid+'|'+digest(recipient)),ref=root.doc(id),quota=db.doc('libraryConnectionLimits/'+digest(uid)+'-'+new Date(stamp).toISOString().slice(0,10));
   await db.runTransaction(async tx=>{
    const [grant,prior,budget,existing,prefs]=await Promise.all([tx.get(approval(uid)),tx.get(ref),tx.get(quota),tx.get(root.where('ownerUid','==',uid).limit(51)),tx.get(db.doc('users/'+uid+'/preferences/library'))]);
    if(recipientUid&&!await canConnect(tx,recipientUid))error('failed-precondition','The address must belong to a verified, approved member.');
    if(!activeApproval(grant.data())||!await hasPremium(uid,tx))error('permission-denied','Connected Libraries requires an approved Premium account.');
    const old=prior.data();
    if(old&&(['accepted','paused'].includes(old.status)||(old.status==='pending'&&old.expiresAt>stamp)))error('already-exists','A connection or active invitation already exists.');
    if((budget.data()?.count||0)>=10)error('resource-exhausted','Daily connection invitation limit reached.');
    if(!old&&existing.size>=50)error('resource-exhausted','You have reached the 50-connection limit. Remove an old connection first.');
    const libraryName=String(prefs.data()?.libraryName||'Personal Library').slice(0,100);
    tx.set(ref,{ownerUid:uid,ownerEmail:email,recipientEmail:recipient,recipientHash:digest(recipient),recipientUid,guestUid:'',status:'pending',collections,libraryName,createdAt:stamp,expiresAt:stamp+7*86400000});
    tx.set(quota,{count:(budget.data()?.count||0)+1});
   });
   return {status:'pending',emailStatus:await sendEmail(ref,uid,stamp)};
  }
  if(data.action==='list'){
   const queries=[root.where('ownerUid','==',uid),root.where('recipientHash','==',emailHash),root.where('guestUid','==',uid)];
   const snapshots=await Promise.all(queries.map(q=>q.limit(200).get()));
   const found=new Map();
   for(const snap of snapshots)for(const doc of snap.docs){const row=doc.data();if(visible(row,uid,emailHash)){const out=publicConnection(doc.id,row,uid);if(out.status==='pending'&&out.expiresAt<=stamp)out.status='expired';if(out.recipientEmail===undefined)delete out.recipientEmail;found.set(doc.id,out)}}
   return {connections:[...found.values()].sort((a,b)=>a.libraryName.localeCompare(b.libraryName))};
  }
  if(!validId(data.id))error('invalid-argument','Invalid connection.');
  const ref=root.doc(data.id);
  if(data.action==='resend')return {status:'pending',emailStatus:await sendEmail(ref,uid,stamp)};
  if(['accept','decline','revoke','leave'].includes(data.action)){
   return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),row=snap.data();
    if(!row||!visible(row,uid,emailHash)||!await isApproved(tx,uid))error('permission-denied','Connection unavailable.');
    if(data.action==='revoke'&&row.ownerUid===uid){tx.delete(ref);return {status:'revoked'}}
    if(data.action==='leave'&&row.status==='accepted'&&row.guestUid===uid){tx.delete(ref);return {status:'removed'}}
    if(row.status!=='pending'||row.recipientHash!==emailHash||row.ownerUid===uid||row.expiresAt<=stamp)error('permission-denied','Invitation unavailable or expired.');
    if(data.action==='decline'){tx.delete(ref);return {status:'declined'}}
    if(data.action!=='accept'||!await hasPremium(uid,tx)||!await canConnect(tx,row.ownerUid))error('permission-denied','Connection unavailable.');
    tx.update(ref,{status:'accepted',guestUid:uid,acceptedAt:stamp});return {status:'accepted'};
   });
  }
  if(data.action==='editCollections'){
   if(!Array.isArray(data.collections)||data.collections.length<1||data.collections.length>COLLECTIONS.length||data.collections.some(k=>!COLLECTIONS.includes(k))||new Set(data.collections).size!==data.collections.length)error('invalid-argument','Choose valid, nonduplicate shared lists.');
   const next=COLLECTIONS.filter(k=>data.collections.includes(k));
   return db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row||row.ownerUid!==uid||row.status!=='accepted'||!row.guestUid||!await canConnect(tx,uid))error('permission-denied','Only the library owner can edit an accepted connection.');
    if(!await canConnect(tx,row.guestUid))error('permission-denied','Recipient access is no longer valid.');
    tx.update(ref,{collections:next,scopeUpdatedAt:stamp,...(!next.includes('owned')?{borrowingAllowed:false}:{})});
    return {status:'updated',collections:next};
   });
  }
  if(data.action==='editMetadata'){
   if(typeof data.bookId!=='string'||!data.bookId||data.bookId.length>180||data.bookId.includes('/')||typeof data.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(data.expectedRevision))error('invalid-argument','Invalid book or revision.');
   const changes=data.changes;
   if(!changes||Array.isArray(changes)||typeof changes!=='object')error('invalid-argument','Select permitted metadata fields.');
   const keys=Object.keys(changes);
   if(!keys.length||keys.length>CONTRIBUTOR_FIELDS.length||keys.some(k=>!CONTRIBUTOR_FIELDS.includes(k)))error('invalid-argument','Only public bibliographic fields may be edited.');
   const cleaned={};
   for(const k of keys){
    const value=changes[k];
    if(k==='durationMinutes'){
     if(!Number.isInteger(value)||value<0||value>599999)error('invalid-argument','Enter a valid audiobook duration.');
     cleaned[k]=value;
    }else if(k==='pages'){
     if(!Number.isInteger(value)||value<0||value>100000)error('invalid-argument','Enter a valid page count.');
     cleaned[k]=value;
    }else{
     if(typeof value!=='string'||value.length>500||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value))error('invalid-argument','Invalid metadata value.');
     cleaned[k]=value.trim();
     if(k==='title'&&!cleaned[k])error('invalid-argument','A book title cannot be empty.');
    }
   }
   return db.runTransaction(async tx=>{
    const connection=(await tx.get(ref)).data();
    if(!connection||connection.status!=='accepted'||connection.guestUid!==uid||connection.role!=='contributor'||!await canConnect(tx,uid)||!await canConnect(tx,connection.ownerUid))error('permission-denied','Contributor access is not active.');
    const selected=COLLECTIONS.filter(k=>Array.isArray(connection.collections)&&connection.collections.includes(k));
    if(!selected.length)error('permission-denied','No shared collections are available.');
    const target=db.doc('users/'+connection.ownerUid+'/books/'+data.bookId),snapshot=await tx.get(target);
    if(!snapshot.exists)error('not-found','Book is no longer available.');
    const current=snapshot.data();
    if(!selected.some(k=>current[k]===true))error('permission-denied','Book is not included in shared collections.');
    if(publicRevision(current)!==data.expectedRevision)error('aborted','Book details changed. Refresh the shared library before editing.');
    if(keys.some(k=>!applicable(current,k)))error('invalid-argument','Use only fields for the selected book format.');
    const updated=Object.fromEntries(Object.entries(cleaned).filter(([k,v])=>current[k]!==v));
    if(!Object.keys(updated).length)return {status:'unchanged',revision:publicRevision(current)};
    const after={...current,...updated};
    tx.update(target,updated);
    tx.set(db.doc('libraryContributorEditsV1/'+randomUUID()),{connectionId:data.id,ownerUid:connection.ownerUid,contributorUid:uid,bookId:data.bookId,fields:Object.keys(updated),createdAt:stamp});
    return {status:'updated',revision:publicRevision(after)};
   });
  }
  if(data.action==='view'){
   const cursor=data.cursor;if(cursor!=null&&(typeof cursor!=='string'||!cursor.length||cursor.length>1500||cursor.includes('/')||cursor==='.'||cursor==='..'))error('invalid-argument','Invalid page.');
   return db.runTransaction(async tx=>{
    const grantSnap=await tx.get(ref),row=grantSnap.data();
    if(!row||row.status!=='accepted'||row.guestUid!==uid||!await canConnect(tx,uid)||!await canConnect(tx,row.ownerUid))error('permission-denied','Connection unavailable.');
    const selected=COLLECTIONS.filter(k=>Array.isArray(row.collections)&&row.collections.includes(k));
    if(!selected.length)error('permission-denied','No collections are currently shared.');
    const source=db.collection('users/'+row.ownerUid+'/books'),delta=data.after!=null;
    const key=id=>digest(data.id+'|'+id);
    let grant,docs,more=false,removed=[];
    if(data.grant!=null||delta){
     const t=grantSnap.updateTime;
     grant=digest([data.id,t.seconds,t.nanoseconds].join(':'));
     if(data.grant!==grant)error('permission-denied','Sharing access changed.');
    }
    if(delta){
     const after=data.after;
     if(cursor!=null||!Number.isSafeInteger(after)||after<0)error('invalid-argument','Invalid shared checkpoint.');
     const {Timestamp}=require('firebase-admin/firestore');
     const last=new Timestamp(Math.floor(after/1000000),after%1000000*1000);
     const index=db.collection('sharedChangesV1/'+grant+'/books');
     const marks=await tx.get(index.where('at','>',last).limit(31));
     if(marks.size>30)return {reset:true};
     const current=await Promise.all(marks.docs.map(m=>tx.get(source.doc(m.id))));
     // Deleted or newly private records are only represented by an opaque
     // removal key. Never replay a former version of a projected book.
     docs=current.filter(d=>{
      if(d.exists&&selected.some(k=>d.data()[k]===true))return true;
      removed.push(key(d.id));return false;
     });
    }else{
     const filters=selected.map(k=>Filter.where(k,'==',true));
     let query=source.where(filters.length===1?filters[0]:Filter.or(...filters)).orderBy(FieldPath.documentId());
     if(cursor)query=query.startAfter(cursor);
     const snap=await tx.get(query.limit(31));
     docs=snap.docs.slice(0,30);more=snap.docs.length>30;
    }
    const prefs=await tx.get(db.doc('users/'+row.ownerUid+'/preferences/library'));
    const books=await Promise.all(docs.map(async d=>{
     const b=d.data(),out=projectBook(b,row.collections);out.sharedRecordId=d.id;
     if(grant)out.sharedSyncKey=key(d.id);
     if(!out.updatedAt&&typeof d.updateTime?.toDate==='function')out.updatedAt=d.updateTime.toDate().toISOString();
     if(row.role==='contributor'){out.sharedBookId=d.id;out.sharedRevision=publicRevision(b)}
     if(row.borrowingAllowed===true&&eligibleForLoan(b,selected)){
      // Only expose the copy identifier when the owner explicitly permits lending and inventory access.
      const lock=(await tx.get(db.doc('libraryLoanLocksV1/'+loanLockId(row.ownerUid,d.id)))).data();
      out.loanBookId=d.id;out.loanAvailability=lock?'reserved':'available';
     }
     return out;
    }));
    // Keep callable results comfortably below its response limit even for manual photos.
    let bytes=0,count=0;
    for(const book of books){const size=Buffer.byteLength(JSON.stringify(book),'utf8');if(count&&bytes+size>5*1024*1024)break;bytes+=size;count++}
    if(delta&&count<books.length)return {reset:true};
    return {libraryName:String(prefs.data()?.libraryName||row.libraryName||'Personal Library').slice(0,100),collections:selected,books:books.slice(0,count),
     ...(grant?{grant}:{}),...(delta?{delta:true,removed}:{}),nextCursor:count>0&&(count<docs.length||more)?docs[count-1].id:null};
   });
  }
  error('invalid-argument','Unknown connection action.');
 };
}
module.exports={connectionHandler,projectBook,publicRevision,CONTRIBUTOR_FIELDS};
