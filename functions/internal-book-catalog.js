'use strict';
const {createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const clean=v=>String(v||'').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function isbnKey(value){
 const raw=String(value||'').trim();
 if(!raw||!/^[0-9Xx\s-]+$/.test(raw))return '';
 const s=raw.replace(/[\s-]/g,'').toUpperCase();
 if(/^97[89]\d{10}$/.test(s)&&[...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0)return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0){const p='978'+s.slice(0,9);return p+((10-[...p].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10)}
 return '';
}
function project(b){
 if(!b||b.demo===true||b.catalogSharing===false||!clean(b.title)||!clean(b.author))return null;
 const result={};
 for(const k of ['title','author','publisher','published','genre','series','volume','language','edition','format'])if(typeof b[k]==='string'&&b[k].trim())result[k]=b[k].trim().slice(0,1000);
 const isbn=isbnKey(b.isbn);if(isbn)result.isbn=isbn;
 if(Number.isSafeInteger(Number(b.pages))&&Number(b.pages)>0&&Number(b.pages)<=100000)result.pages=Number(b.pages);
 if(typeof b.cover==='string'&&b.cover.length<=2000&&/^https:\/\/(?:books\.google\.[a-z.]+|covers\.openlibrary\.org)\//i.test(b.cover))result.cover=b.cover;
 return result;
}
function recordKeys(b){
 const t=clean(b.title),a=clean(b.author),isbn=isbnKey(b.isbn);
 return [...new Set([hash(['title',t]),hash(['author',a]),hash(['title-author',t,a]),hash(['auto',t]),hash(['auto',a]),hash(['auto',t+' '+a]),hash(['auto',a+' '+t]),...(isbn?[hash(['isbn',isbn])]:[])])];
}
function searchKey(data){
 const raw=String(data.query||'').trim(),q=clean(raw),mode=data.mode;
 if(!raw||raw.length>1000)return null;
 const isbn=isbnKey(data.isbn||raw);
 if(isbn&&['auto','isbn','asin'].includes(mode))return hash(['isbn',isbn]);
 if(mode==='isbn'||mode==='asin')return null;
 const title=clean(data.title),author=clean(data.author);
 if(mode==='title-author'||mode==='auto'&&title&&author)return title&&author?hash(['title-author',title,author]):null;
 if(['title','author','auto'].includes(mode)&&q)return hash([mode,q]);
 return null;
}
function catalogService({db,FieldPath,HttpsError,requireOwner,projectId,now=()=>Date.now()}){
 const fail=(code,msg)=>{throw new HttpsError(code,msg)};
 const root=db.collection('internalBookCatalogV1'),state=db.doc('internalBookCatalogMetaV1/state');
 const approved=async uid=>(await db.doc('approvedUsers/'+uid).get()).data()?.enabled===true;
 const dev=()=>{if(projectId()!=='thousandth-chapter-dev')fail('failed-precondition','Development project only.')};
 async function syncCopy(uid,id){
  dev();if(!uid||!id)return;
  const ref=root.doc(hash(['copy',uid,id])),source=db.doc('users/'+uid+'/books/'+id);
  await db.runTransaction(async tx=>{
   const [snap,prior]=await Promise.all([tx.get(source),tx.get(ref)]);
   const book=project(snap.data());
   if(!snap.exists||!book){if(prior.exists)tx.delete(ref);return}
   const keys=recordKeys(book),old=prior.data();
   if(old&&JSON.stringify(old.book)===JSON.stringify(book))return;
   tx.set(ref,{uid,book,keys});
  });
 }
 async function handle(req){
  dev();const uid=req.auth?.uid,data=req.data||{};
  if(!uid||req.auth.token?.email_verified!==true||!await approved(uid))fail('permission-denied','Sign in with an approved account.');
  if(data.action==='backfill'){
   await requireOwner(req);
   const current=(await state.get()).data()||{};
   if(current.complete===true)return {status:'complete',processed:0};
   const cursor=typeof current.cursor==='string'?current.cursor:'';
   let q=db.collectionGroup('books').orderBy(FieldPath.documentId()).limit(50);
   if(cursor)q=q.startAfter(db.doc(cursor));
   const batch=await q.get();
   for(const d of batch.docs){const p=d.ref.path.split('/');if(p.length===4&&p[0]==='users'&&p[2]==='books')await syncCopy(p[1],p[3])}
   const complete=batch.size<50,next=batch.docs.at(-1)?.ref.path||cursor;
   return db.runTransaction(async tx=>{
    const prior=(await tx.get(state)).data()||{};
    if(prior.complete)return {status:'complete',processed:0};
    if((prior.cursor||'')!==cursor)return {status:'more',processed:0};
    tx.set(state,{cursor:next,complete,updatedAt:now()},{merge:true});
    return {status:complete?'complete':'more',processed:batch.size};
   });
  }
  const key=searchKey(data);
  if(!key)return {status:'ready',books:[]};
  const ready=(await state.get()).data()?.complete===true;
  const snap=await root.where('keys','array-contains',key).limit(201).get();
  const rows=snap.docs.map(d=>d.data()).filter(r=>typeof r.uid==='string'&&r.uid&&!r.uid.includes('/'));
  const ids=[...new Set(rows.map(r=>r.uid))],allowed=new Set();
  for(let i=0;i<ids.length;i+=100){const group=ids.slice(i,i+100),grants=await db.getAll(...group.map(id=>db.doc('approvedUsers/'+id)));grants.forEach((g,j)=>{if(g.data()?.enabled===true)allowed.add(group[j])})}
  // Only public bibliographic fields leave this server. Never return who owns
  // a title, account IDs, personal photographs, notes, ratings, or shelf data.
  const result=new Map();
  for(const row of rows){if(!allowed.has(row.uid))continue;const b=project(row.book);if(!b)continue;const k=isbnKey(b.isbn)||JSON.stringify([clean(b.title),clean(b.author),b.format||'',b.edition||'',b.published||'']);const previous=result.get(k);if(!previous||Object.keys(b).length>Object.keys(previous).length)result.set(k,b)}
  return {status:ready&&snap.size<=200?'ready':'partial',books:[...result.values()].slice(0,100)};
 }
 return {syncCopy,handle};
}
module.exports={catalogService,isbnKey,project,recordKeys,searchKey};
