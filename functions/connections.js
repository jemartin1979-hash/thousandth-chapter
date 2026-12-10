'use strict';
const {createHash,randomUUID}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest('hex');
const COLLECTIONS=['owned','tbr','wishlist'];
// Opaque, connection-scoped references never expose another member's document ID.
const manualMatchToken=(connectionId,bookId)=>digest(JSON.stringify(['manualBookLinkV1',connectionId,bookId]));
const manualLinkEligible=b=>b?.owned===true&&b.borrowed!==true&&typeof b.title==='string'&&!!b.title.trim()&&b.title.length<=1000;
const validBookId=id=>typeof id==='string'&&id.length>0&&id.length<=180&&!id.includes('/')&&id!=='.'&&id!=='..';
const loanLockId=(owner,id)=>digest(JSON.stringify([owner,id]));
const eligibleForLoan=(b,selected)=>selected.includes('owned')&&b?.owned===true&&b.borrowed!==true&&b.lendable===true&&typeof b.title==='string'&&b.title.trim()&&!/audio|ebook|e-book|kindle|digital/i.test(b.format||'');
const CONTRIBUTOR_FIELDS=['title','subtitle','author','publisher','published','pages','genre','language','edition'];
const publicRevision=b=>digest(JSON.stringify(CONTRIBUTOR_FIELDS.map(k=>b?.[k]??null)));
const FIELDS=['title','author','isbn','publisher','published','pages','genre','series','volume','language','edition','format','description','owned','tbr','wishlist','signed','firstEdition','arc','cover'];
function projectBook(book,collections){
 const result={};
 for(const k of FIELDS){
  if(COLLECTIONS.includes(k)){if(collections.includes(k))result[k]=book[k]===true;continue}
  const value=book[k];
  if(k==='cover'){if(typeof value==='string'&&/^https:\/\/(books\.google\.[a-z.]+|covers\.openlibrary\.org)\//i.test(value)&&value.length<=2000)result[k]=value;continue}
  if(typeof value==='string')result[k]=value.slice(0,k==='description'?3000:1000);
  else if(typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))result[k]=value;
 }
 return result;
}
function connectionHandler({db,Filter,FieldPath,HttpsError,project,notify,recipientAccount,now=()=>Date.now()}){
 const error=(code,message)=>{throw new HttpsError(code,message)};
 const root=db.collection('libraryConnectionsV1');
 const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
 const emailAddress=email=>typeof email==='string'?email.trim().toLowerCase():'';
 const validEmail=email=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
 const approval=uid=>db.doc('approvedUsers/'+uid);
 const isApproved=async(tx,uid)=>(await tx.get(approval(uid))).data()?.enabled===true;
 const visible=(row,uid,emailHash)=>row.ownerUid===uid||(row.status==='pending'&&row.recipientHash===emailHash&&(!row.recipientUid||row.recipientUid===uid))||(row.status==='accepted'&&row.guestUid===uid);
 const publicConnection=(id,row,uid)=>({id,direction:row.ownerUid===uid?'outgoing':'incoming',status:row.status,libraryName:row.libraryName,ownerEmail:row.ownerEmail,recipientEmail:row.ownerUid===uid?row.recipientEmail:undefined,collections:row.collections,expiresAt:row.status==='pending'?row.expiresAt:0,emailStatus:row.ownerUid===uid?row.delivery?.status||'not-sent':null});
 // Reserve the shared transactional-mail budget before contacting the provider.
 // No email is sent inside a retryable transaction.
 async function sendEmail(ref,uid,stamp){
  if(!notify)return 'not-sent';
  const attempt=randomUUID(),day=new Date(stamp).toISOString().slice(0,10);
  const reserved=await db.runTransaction(async tx=>{
   const row=(await tx.get(ref)).data();
   if(!row||row.ownerUid!==uid||row.status!=='pending'||row.expiresAt<=stamp||!await isApproved(tx,uid))error('permission-denied','Invitation unavailable.');
   if(row.recipientUid){
    const choices=(await tx.get(db.doc('users/'+row.recipientUid+'/preferences/notifications'))).data();
    if(choices?.email_invitation===false){
     tx.update(ref,{delivery:{status:'skipped',attempt,requestedAt:stamp}});
     return {skipped:true};
    }
   }
   const global=db.doc('invitationEmailLimits/global-'+day),actor=db.doc('libraryConnectionMailLimits/user-'+digest(uid)+'-'+day),recipient=db.doc('invitationEmailLimits/recipient-'+row.recipientHash);
   const [g,a,r]=await Promise.all([tx.get(global),tx.get(actor),tx.get(recipient)]);
   if((g.data()?.count||0)>=80||(a.data()?.count||0)>=10||(r.data()?.lastAt||0)+600000>stamp)return null;
   if(row.recipientUid&&!await isApproved(tx,row.recipientUid))return null;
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
  if((await approval(uid).get()).data()?.enabled!==true)error('permission-denied','This account cannot use Connected Libraries.');
  const emailHash=digest(email),stamp=now();
  if(data.action==='invite'){
   const recipient=emailAddress(data.email),collections=COLLECTIONS.filter(k=>Array.isArray(data.collections)&&data.collections.includes(k));
   if(!validEmail(recipient)||recipient===email||!collections.length)error('invalid-argument','Enter another email address and select at least one collection.');
   const recipientUid=recipientAccount?await recipientAccount(recipient):'';
   if(recipientAccount&&!recipientUid)error('failed-precondition','The address must belong to a verified, approved member.');
   const id=digest(uid+'|'+digest(recipient)),ref=root.doc(id),quota=db.doc('libraryConnectionLimits/'+digest(uid)+'-'+new Date(stamp).toISOString().slice(0,10));
   await db.runTransaction(async tx=>{
    const [grant,prior,budget,existing,prefs]=await Promise.all([tx.get(approval(uid)),tx.get(ref),tx.get(quota),tx.get(root.where('ownerUid','==',uid).limit(51)),tx.get(db.doc('users/'+uid+'/preferences/library'))]);
    if(recipientUid&&!await isApproved(tx,recipientUid))error('failed-precondition','The address must belong to a verified, approved member.');
    if(grant.data()?.enabled!==true)error('permission-denied','Account not approved.');
    const old=prior.data();
    if(old&&(old.status==='accepted'||(old.status==='pending'&&old.expiresAt>stamp)))error('already-exists','A connection or active invitation already exists.');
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
    if(data.action!=='accept'||!await isApproved(tx,row.ownerUid))error('permission-denied','Connection unavailable.');
    tx.update(ref,{status:'accepted',guestUid:uid,acceptedAt:stamp});return {status:'accepted'};
   });
  }
  if(data.action==='editCollections'){
   if(!Array.isArray(data.collections)||data.collections.length<1||data.collections.length>COLLECTIONS.length||data.collections.some(k=>!COLLECTIONS.includes(k))||new Set(data.collections).size!==data.collections.length)error('invalid-argument','Choose valid, nonduplicate shared lists.');
   const next=COLLECTIONS.filter(k=>data.collections.includes(k));
   return db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row||row.ownerUid!==uid||row.status!=='accepted'||!row.guestUid||!await isApproved(tx,uid))error('permission-denied','Only the library owner can edit an accepted connection.');
    if(!await isApproved(tx,row.guestUid))error('permission-denied','Recipient access is no longer valid.');
    tx.update(ref,{collections:next,scopeUpdatedAt:stamp});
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
    if(k==='pages'){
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
    if(!connection||connection.status!=='accepted'||connection.guestUid!==uid||connection.role!=='contributor'||!await isApproved(tx,uid)||!await isApproved(tx,connection.ownerUid))error('permission-denied','Contributor access is not active.');
    const selected=COLLECTIONS.filter(k=>Array.isArray(connection.collections)&&connection.collections.includes(k));
    if(!selected.length)error('permission-denied','No shared collections are available.');
    const target=db.doc('users/'+connection.ownerUid+'/books/'+data.bookId),snapshot=await tx.get(target);
    if(!snapshot.exists)error('not-found','Book is no longer available.');
    const current=snapshot.data();
    if(!selected.some(k=>current[k]===true))error('permission-denied','Book is not included in shared collections.');
    if(publicRevision(current)!==data.expectedRevision)error('aborted','Book details changed. Refresh the shared library before editing.');
    const updated=Object.fromEntries(Object.entries(cleaned).filter(([k,v])=>current[k]!==v));
    if(!Object.keys(updated).length)return {status:'unchanged',revision:publicRevision(current)};
    const after={...current,...updated};
    tx.update(target,updated);
    tx.set(db.doc('libraryContributorEditsV1/'+randomUUID()),{connectionId:data.id,ownerUid:connection.ownerUid,contributorUid:uid,bookId:data.bookId,fields:Object.keys(updated),createdAt:stamp});
    return {status:'updated',revision:publicRevision(after)};
   });
  }
  if(data.action==='linkOwnedBook'||data.action==='unlinkOwnedBook'){
   const token=data.matchToken,title=data.sharedTitle,linking=data.action==='linkOwnedBook';
   if(!validId(token)||typeof title!=='string'||!title.trim()||title.length>1000||(linking&&!validBookId(data.ownBookId)))error('invalid-argument','Choose an owned book and refresh the shared library if necessary.');
   return db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row||row.status!=='accepted'||row.guestUid!==uid||row.ownerUid===uid||!Array.isArray(row.collections)||!row.collections.includes('owned')||!await isApproved(tx,uid)||!await isApproved(tx,row.ownerUid))error('permission-denied','Shared inventory access is not active.');
    const sharedQuery=db.collection('users/'+row.ownerUid+'/books').where('title','==',title).limit(100);
    const matches=(await tx.get(sharedQuery)).docs.filter(d=>manualMatchToken(data.id,d.id)===token&&manualLinkEligible(d.data()));
    if(matches.length!==1)error('not-found','The shared book is unavailable or has changed. Refresh and try again.');
    const shared=matches[0],linkRef=db.doc('manualBookLinksV1/'+token);
    const prior=(await tx.get(linkRef)).data();
    if(prior&&(prior.viewerUid!==uid||prior.connectionId!==data.id||prior.sharedOwnerUid!==row.ownerUid||prior.sharedBookId!==shared.id))error('permission-denied','This link is unavailable.');
    if(!linking){if(prior)tx.delete(linkRef);return {status:'unlinked'}}
    const own=await tx.get(db.doc('users/'+uid+'/books/'+data.ownBookId));
    if(!own.exists||!manualLinkEligible(own.data()))error('failed-precondition','Select a book you currently own.');
    if(prior?.ownBookId===own.id)return {status:'linked',communityStatus:prior.communityStatus};
    // A reader assertion is immediately useful for their private matching display.
    // It is not authorization to merge public works or count either user's rating.
    tx.set(linkRef,{version:1,connectionId:data.id,viewerUid:uid,ownBookId:own.id,sharedOwnerUid:row.ownerUid,sharedBookId:shared.id,communityStatus:'pendingReview',createdAt:stamp});
    return {status:'linked',communityStatus:'pendingReview'};
   });
  }
  if(data.action==='view'){
   const cursor=data.cursor;if(cursor!=null&&(typeof cursor!=='string'||!cursor.length||cursor.length>1500||cursor.includes('/')||cursor==='.'||cursor==='..'))error('invalid-argument','Invalid page.');
   return db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(!row||row.status!=='accepted'||row.guestUid!==uid||!await isApproved(tx,uid)||!await isApproved(tx,row.ownerUid))error('permission-denied','Connection unavailable.');
    const selected=COLLECTIONS.filter(k=>Array.isArray(row.collections)&&row.collections.includes(k));
    if(!selected.length)error('permission-denied','No collections are currently shared.');
    const filters=selected.map(k=>Filter.where(k,'==',true));
    let query=db.collection('users/'+row.ownerUid+'/books').where(filters.length===1?filters[0]:Filter.or(...filters)).orderBy(FieldPath.documentId());
    if(cursor)query=query.startAfter(cursor);
    const snap=await tx.get(query.limit(31)),docs=snap.docs.slice(0,30),prefs=await tx.get(db.doc('users/'+row.ownerUid+'/preferences/library'));
    const books=await Promise.all(docs.map(async d=>{
     const b=d.data(),out=projectBook(b,selected);
     if(row.role==='contributor'){out.sharedBookId=d.id;out.sharedRevision=publicRevision(b)}
     if(selected.includes('owned')&&manualLinkEligible(b)){
      const token=manualMatchToken(data.id,d.id);
      out.matchToken=token;
      const link=(await tx.get(db.doc('manualBookLinksV1/'+token))).data();
      if(link?.viewerUid===uid&&link.connectionId===data.id&&link.sharedOwnerUid===row.ownerUid&&link.sharedBookId===d.id&&validBookId(link.ownBookId))out.linkedOwnBookId=link.ownBookId;
     }
     if(eligibleForLoan(b,selected)){
      // Only expose the copy identifier when the owner explicitly permits lending and inventory access.
      const lock=(await tx.get(db.doc('libraryLoanLocksV1/'+loanLockId(row.ownerUid,d.id)))).data();
      out.loanBookId=d.id;out.loanAvailability=lock?'reserved':'available';
     }
     return out;
    }));
    return {libraryName:String(prefs.data()?.libraryName||row.libraryName||'Personal Library').slice(0,100),collections:selected,books,nextCursor:snap.docs.length>30?docs[docs.length-1].id:null};
   });
  }
  error('invalid-argument','Unknown connection action.');
 };
}
module.exports={connectionHandler,projectBook,publicRevision,CONTRIBUTOR_FIELDS};
