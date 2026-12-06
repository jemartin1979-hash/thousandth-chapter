'use strict';
const {createHash}=require('node:crypto');
const digest=s=>createHash('sha256').update(s).digest('hex');
const COLLECTIONS=['owned','tbr','wishlist'];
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
function connectionHandler({db,Filter,FieldPath,HttpsError,project,now=()=>Date.now()}){
 const error=(code,message)=>{throw new HttpsError(code,message)};
 const root=db.collection('libraryConnectionsV1');
 const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
 const emailAddress=email=>typeof email==='string'?email.trim().toLowerCase():'';
 const validEmail=email=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
 const approval=uid=>db.doc('approvedUsers/'+uid);
 const isApproved=async(tx,uid)=>(await tx.get(approval(uid))).data()?.enabled===true;
 const visible=(row,uid,emailHash)=>row.ownerUid===uid||(row.status==='pending'&&row.recipientHash===emailHash)||(row.status==='accepted'&&row.guestUid===uid);
 const publicConnection=(id,row,uid)=>({id,direction:row.ownerUid===uid?'outgoing':'incoming',status:row.status,libraryName:row.libraryName,ownerEmail:row.ownerEmail,recipientEmail:row.ownerUid===uid?row.recipientEmail:undefined,collections:row.collections,expiresAt:row.status==='pending'?row.expiresAt:0});
 return async request=>{
  if(project()!=='thousandth-chapter-dev')error('failed-precondition','Development project only.');
  const auth=request.auth,data=request.data||{},uid=auth?.uid,email=emailAddress(auth?.token?.email);
  if(!uid||auth.token.email_verified!==true||!validEmail(email))error('permission-denied','Sign in with a verified account.');
  if((await approval(uid).get()).data()?.enabled!==true)error('permission-denied','This account cannot use Connected Libraries.');
  const emailHash=digest(email),stamp=now();
  if(data.action==='invite'){
   const recipient=emailAddress(data.email),collections=COLLECTIONS.filter(k=>Array.isArray(data.collections)&&data.collections.includes(k));
   if(!validEmail(recipient)||recipient===email||!collections.length)error('invalid-argument','Enter another email address and select at least one collection.');
   const id=digest(uid+'|'+digest(recipient)),ref=root.doc(id),quota=db.doc('libraryConnectionLimits/'+digest(uid)+'-'+new Date(stamp).toISOString().slice(0,10));
   await db.runTransaction(async tx=>{
    const [grant,prior,budget,existing,prefs]=await Promise.all([tx.get(approval(uid)),tx.get(ref),tx.get(quota),tx.get(root.where('ownerUid','==',uid).limit(51)),tx.get(db.doc('users/'+uid+'/preferences/library'))]);
    if(grant.data()?.enabled!==true)error('permission-denied','Account not approved.');
    const old=prior.data();
    if(old&&(old.status==='accepted'||(old.status==='pending'&&old.expiresAt>stamp)))error('already-exists','A connection or active invitation already exists.');
    if((budget.data()?.count||0)>=10)error('resource-exhausted','Daily connection invitation limit reached.');
    if(!old&&existing.size>=50)error('resource-exhausted','You have reached the 50-connection limit. Remove an old connection first.');
    const libraryName=String(prefs.data()?.libraryName||'Personal Library').slice(0,100);
    tx.set(ref,{ownerUid:uid,ownerEmail:email,recipientEmail:recipient,recipientHash:digest(recipient),guestUid:'',status:'pending',collections,libraryName,createdAt:stamp,expiresAt:stamp+7*86400000});
    tx.set(quota,{count:(budget.data()?.count||0)+1});
   });
   return {status:'pending'};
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
    return {libraryName:String(prefs.data()?.libraryName||row.libraryName||'Personal Library').slice(0,100),collections:selected,books:docs.map(d=>projectBook(d.data(),selected)),nextCursor:snap.docs.length>30?docs[docs.length-1].id:null};
   });
  }
  error('invalid-argument','Unknown connection action.');
 };
}
module.exports={connectionHandler,projectBook};
