'use strict';
const {createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const clean=v=>typeof v==='string'?v.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/g,' ').trim():'';
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=180&&!id.includes('/')&&id!=='.'&&id!=='..';
const validKey=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
function workKey(book){
 const title=clean(book?.title),author=clean(book?.author);
 if(!title||!author||title.length>1000||author.length>1000||book?.demo===true)return null;
 return hash(['work-v1',title,author]);
}
function ratingValue(book){
 const v=book?.rating;
 return typeof v==='number'&&Number.isFinite(v)&&v>=0.25&&v<=5&&Number.isInteger(v*4)?v:null;
}
function summarize(rows,approved){
 const readers=new Map();
 for(const row of rows){
  if(!approved.has(row.uid)||ratingValue(row)===null)continue;
  const old=readers.get(row.uid);
  if(!old||row.ratedAt>old.ratedAt||row.ratedAt===old.ratedAt&&row.copyKey>old.copyKey)readers.set(row.uid,row);
 }
 if(readers.size<5)return {status:'insufficient'};
 return {status:'ready',count:readers.size,average:Math.round([...readers.values()].reduce((n,r)=>n+r.rating,0)/readers.size*100)/100};
}
const projectionId=(uid,id)=>hash(['rating-copy-v1',uid,id]);
const publicMeta=b=>({title:String(b?.title||'').slice(0,1000),author:String(b?.author||'').slice(0,1000),isbn:String(b?.isbn||'').slice(0,100),format:String(b?.format||'').slice(0,100)});
function communityService({db,FieldPath,HttpsError,requireOwner,project,now=()=>Date.now()}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const ratings=db.collection('communityRatingContributionsV1'),edges=db.collection('communityWorkEdgesV1'),links=db.collection('manualBookLinksV1'),meta=db.doc('communityRatingMetaV1/state');
 const bookRef=(uid,id)=>db.doc('users/'+uid+'/books/'+id);
 const approved=async uid=>(await db.doc('approvedUsers/'+uid).get()).data()?.enabled===true;
 const dev=()=>{if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.')};
 async function syncCopy(uid,id){
  dev();if(!uid||!validId(id))return;
  const ref=ratings.doc(projectionId(uid,id));
  await db.runTransaction(async tx=>{
   const [source,prior]=await Promise.all([tx.get(bookRef(uid,id)),tx.get(ref)]);
   const b=source.data(),old=prior.data(),key=workKey(b),rating=ratingValue(b);
   if(!source.exists||!key||rating===null){if(prior.exists)tx.delete(ref);return}
   if(old?.workKey===key&&old.rating===rating)return;
   const ratedAt=source.updateTime?.toMillis?.()??now();
   tx.set(ref,{uid,copyKey:ref.id,workKey:key,rating,ratedAt});
  });
 }
 async function connectedKeys(start){
  const visited=new Set([start]),queue=[start];
  while(queue.length){
   const key=queue.shift(),snap=await edges.where('keys','array-contains',key).limit(21).get();
   if(snap.size>20)fail('resource-exhausted','This book identity requires review.');
   for(const doc of snap.docs){const edge=doc.data();if(edge.active!==true||!Array.isArray(edge.keys))continue;
    for(const k of edge.keys){if(!validKey(k))fail('failed-precondition','Book identity requires review.');if(!visited.has(k)){visited.add(k);queue.push(k);if(visited.size>20)fail('resource-exhausted','This book identity requires review.')}}
   }
  }
  return [...visited];
 }
 async function reviewData(doc,tx=null){
  const row=doc.data();if(!row||!validId(row.ownBookId)||!validId(row.sharedBookId)||!row.viewerUid||!row.sharedOwnerUid)return null;
  const read=ref=>tx?tx.get(ref):ref.get();
  const [a,b]=await Promise.all([read(bookRef(row.viewerUid,row.ownBookId)),read(bookRef(row.sharedOwnerUid,row.sharedBookId))]);
  const first=a.data(),second=b.data(),keys=[workKey(first),workKey(second)];
  if(!a.exists||!b.exists||keys.some(k=>!k)||first.owned!==true||second.owned!==true||first.borrowed===true||second.borrowed===true)return null;
  return {id:doc.id,first:publicMeta(first),second:publicMeta(second),keys,revision:hash([keys,publicMeta(first),publicMeta(second),row.viewerUid,row.ownBookId,row.sharedOwnerUid,row.sharedBookId]),createdAt:row.createdAt||0};
 }
 async function handle(request){
  dev();const data=request.data||{},uid=request.auth?.uid;
  if(!uid||request.auth.token?.email_verified!==true||!await approved(uid))fail('permission-denied','Sign in with an approved account.');
  if(data.action==='get'){
   if(!validId(data.bookId))fail('invalid-argument','Invalid book.');
   const snap=await bookRef(uid,data.bookId).get(),key=workKey(snap.data());
   if(!snap.exists)fail('not-found','Book unavailable.');
   if(!key)return {status:'unidentified'};
   if((await meta.get()).data()?.backfillComplete!==true)return {status:'preparing'};
   const keys=await connectedKeys(key),result=await ratings.where('workKey','in',keys).limit(2001).get();
   // Never show an average calculated from a truncated set.
   if(result.size>2000)return {status:'unavailable'};
   const rows=result.docs.map(d=>d.data()),ids=[...new Set(rows.map(r=>r.uid).filter(v=>typeof v==='string'&&v&&!v.includes('/')))],allowed=new Set();
   for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100),grants=await db.getAll(...batch.map(id=>db.doc('approvedUsers/'+id)));grants.forEach((g,j)=>{if(g.data()?.enabled===true)allowed.add(batch[j])})}
   return summarize(rows,allowed);
  }
  await requireOwner(request);
  if(data.action==='listPending'){
   const snap=await links.where('communityStatus','==','pendingReview').limit(50).get(),items=await Promise.all(snap.docs.map(d=>reviewData(d)));
   return {items:items.map((item,i)=>item||{id:snap.docs[i].id,unavailable:true})};
  }
  if(data.action==='review'){
   if(!validKey(data.id)||!['approve','reject'].includes(data.decision))fail('invalid-argument','Invalid review.');
   return db.runTransaction(async tx=>{
    const ref=links.doc(data.id),doc=await tx.get(ref),row=doc.data();
    if(row?.communityStatus!=='pendingReview')fail('aborted','This link has already changed. Refresh the list.');
    if(data.decision==='reject'){tx.update(ref,{communityStatus:'rejected',reviewedAt:now()});return {status:'rejected'}}
    const item=await reviewData(doc,tx);
    if(!item||item.revision!==data.revision)fail('aborted','The books changed. Refresh and review again.');
    if(!validKey(row.connectionId))fail('permission-denied','Connection unavailable.');
    const [grant,viewer,owner]=await Promise.all([tx.get(db.doc('libraryConnectionsV1/'+row.connectionId)),tx.get(db.doc('approvedUsers/'+row.viewerUid)),tx.get(db.doc('approvedUsers/'+row.sharedOwnerUid))]);
    const connection=grant.data();
    if(connection?.status!=='accepted'||connection.guestUid!==row.viewerUid||connection.ownerUid!==row.sharedOwnerUid||!connection.collections?.includes('owned')||viewer.data()?.enabled!==true||owner.data()?.enabled!==true)fail('permission-denied','The shared connection is no longer active.');
    const keys=[...new Set(item.keys)].sort();
    // Store a separate, reversible catalog edge; no personal book is modified.
    if(keys.length===2)tx.set(edges.doc(hash(['edge-v1',keys])),{keys,first:item.first,second:item.second,active:true,approvedAt:now()});
    tx.update(ref,{communityStatus:'approved',reviewedAt:now()});return {status:'approved'};
   });
  }
  if(data.action==='listApproved'){
   const snap=await edges.where('active','==',true).limit(50).get();
   return {items:snap.docs.map(d=>({id:d.id,first:d.data().first,second:d.data().second}))};
  }
  if(data.action==='revokeEdge'){
   if(!validKey(data.id))fail('invalid-argument','Invalid catalog link.');
   const ref=edges.doc(data.id);
   await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists)fail('not-found','Catalog link unavailable.');tx.update(ref,{active:false,revokedAt:now()})});
   return {status:'revoked'};
  }
  if(data.action==='backfill'){
   const state=(await meta.get()).data()||{};
   if(state.backfillComplete===true)return {status:'complete',processed:0};
   const cursor=typeof state.cursor==='string'?state.cursor:'';
   let query=db.collectionGroup('books').orderBy(FieldPath.documentId()).limit(50);
   if(cursor)query=query.startAfter(db.doc(cursor));
   const batch=await query.get();
   for(const d of batch.docs){const parts=d.ref.path.split('/');if(parts.length===4&&parts[0]==='users'&&parts[2]==='books')await syncCopy(parts[1],parts[3])}
   const complete=batch.size<50,next=batch.docs.at(-1)?.ref.path||cursor;
   return db.runTransaction(async tx=>{
    const prior=(await tx.get(meta)).data()||{};
    if(prior.backfillComplete)return {status:'complete',processed:0};
    if((prior.cursor||'')!==cursor)return {status:'more',processed:0};
    tx.set(meta,{cursor:next,backfillComplete:complete,updatedAt:now()},{merge:true});
    return {status:complete?'complete':'more',processed:batch.size};
   });
  }
  fail('invalid-argument','Unknown community rating action.');
 }
 return {syncCopy,handle};
}
module.exports={communityService,workKey,ratingValue,summarize};
