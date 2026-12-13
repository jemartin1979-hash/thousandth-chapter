'use strict';
const {createHash}=require('node:crypto');
const FIELDS=['isbn','title','author','genre','format','publisher','published','pages','series','boxedSet','volume','language','edition'];
const tidy=(x,max=400)=>typeof x==='string'?x.trim().replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').slice(0,max):'';
const searchKey=x=>tidy(x).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const checksum13=x=>[...x].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0;
function isbn13(value){
 const s=String(value??'').replace(/[\s-]/g,'').toUpperCase();
 if(/^97[89]\d{10}$/.test(s)&&checksum13(s))return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0){
  const p='978'+s.slice(0,9);return p+((10-[...p].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10);
 }
 return '';
}
function bibliographic(raw){
 const isbn=isbn13(raw?.isbn);if(!isbn)return null;const record={isbn};
 for(const key of FIELDS.slice(1)){
  if(key==='pages'){const n=Number(raw.pages);if(Number.isSafeInteger(n)&&n>0&&n<=100000)record.pages=n;continue}
  const value=key==='genre'&&Array.isArray(raw.genres)?raw.genres.filter(x=>typeof x==='string').slice(0,12).join(', '):raw[key];
  const v=tidy(typeof value==='number'&&Number.isFinite(value)?String(value):value,key==='title'||key==='author'?400:250);if(v)record[key]=v;
 }
 return record;
}
function providerCover(value,provider){
 try{
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return '';
  if(provider==='openlibrary'&&u.hostname==='covers.openlibrary.org'&&/^\/b\/(?:id|isbn)\/[0-9X]+-[SML]\.jpg$/i.test(u.pathname)){u.search='';return u.href}
  if(provider==='google'&&['books.google.com','books.googleusercontent.com'].includes(u.hostname)&&u.pathname==='/books/content'){
   const id=u.searchParams.get('id');if(!id||!/^[\w-]{1,100}$/.test(id))return '';
   return 'https://books.google.com/books/content?id='+encodeURIComponent(id)+'&printsec=frontcover&img=1&zoom=1';
  }
 }catch{}
 return '';
}
function publicEdition(doc){
 if(doc?.status!=='verified')return null;
 const book=bibliographic(doc.record);if(!book?.title||!book.author)return null;
 const cover=providerCover(doc.record?.cover,doc.sources?.cover);if(cover)book.cover=cover;
 return book;
}
function providerRecord(provider,payload,isbn){
 isbn=isbn13(isbn);if(!isbn)return null;let raw,cover;
 if(provider==='openlibrary'){
  const v=payload?.['ISBN:'+isbn];if(!v)return null;
  const ids=[...(v.identifiers?.isbn_13||[]),...(v.identifiers?.isbn_10||[])].map(isbn13).filter(Boolean);
  if(ids.length&&!ids.includes(isbn))return null;
  raw={isbn,title:v.title,author:(v.authors||[]).map(a=>a.name).join(', '),publisher:(v.publishers||[]).map(a=>a.name).join(', '),published:v.publish_date,pages:v.number_of_pages,genre:(v.subjects||[]).slice(0,10).map(a=>a.name).join(', '),series:Array.isArray(v.series)?v.series.map(s=>typeof s==='string'?s:s.name).join(', '):v.series};
  cover=v.cover?.large||v.cover?.medium||v.cover?.small;
 }else if(provider==='google'){
  const item=(payload?.items||[]).find(x=>(x.volumeInfo?.industryIdentifiers||[]).some(i=>isbn13(i.identifier)===isbn));if(!item)return null;const v=item.volumeInfo;
  raw={isbn,title:v.title,author:(v.authors||[]).join(', '),publisher:v.publisher,published:v.publishedDate,pages:v.pageCount,genre:(v.categories||[]).join(', '),series:v.seriesInfo?.bookSeries?.[0]?.seriesName,language:v.language==='en'?'English':v.language,format:item.saleInfo?.isEbook?'eBook':''};
  cover=v.imageLinks?.extraLarge||v.imageLinks?.large||v.imageLinks?.thumbnail;
 }else return null;
 const record=bibliographic(raw),url=providerCover(typeof cover==='string'?cover.replace(/^http:/,'https:'):'',provider);if(record&&url)record.cover=url;return record;
}
function mergeMissing(existing,incoming,source,provenance={}){
 const record={...existing},sources={...provenance},conflicts=[];
 if(!incoming||isbn13(existing?.isbn)!==isbn13(incoming.isbn))return {record,sources,conflicts};
 for(const k of [...FIELDS,'cover']){
  const value=incoming[k];if(value===undefined||value===null||value==='')continue;
  if(k==='cover'&&!providerCover(value,source))continue;
  if(record[k]===undefined||record[k]===null||record[k]===''){record[k]=value;sources[k]=source}
  else if(String(record[k])!==String(value)&&k!=='isbn')conflicts.push({field:k,value,source});
 }
 return {record,sources,conflicts};
}
function service({db,HttpsError,project,ownerCheck,readAccess,fetcher=fetch,now=Date.now}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const editions=db.collection('ttcCatalogEditionsV1'),reviews=db.collection('ttcCatalogReviewV1');
 const assertProject=()=>{if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development catalog only.')};
 async function approved(request){assertProject();const uid=request.auth?.uid;if(!uid||request.auth.token?.email_verified!==true||(await db.doc('approvedUsers/'+uid).get()).data()?.enabled!==true)fail('permission-denied','Verified approved account required.');return uid}
 async function lookup(request){
  await approved(request);const d=request.data||{},isbn=isbn13(d.isbn);
  if(d.isbn&&!isbn)fail('invalid-argument','Valid ISBN required.');
  // Title/author lookup is available on both plans. Only a successful
  // book save claims a scan, so looking up a scan must never debit usage.
  const access=await readAccess(request);
  if(!access.canChangeBooks)fail('permission-denied','This library is read-only.');
  if(isbn&&!access.premiumFeatures.includes('fullLookup')&&
     !(access.mobileLibrary==='free'&&access.savedIsbnScans<access.limits.savedIsbnScans))
   fail('permission-denied','No Free scans remaining.');
  if(isbn){const book=publicEdition((await editions.doc(isbn).get()).data());return {books:book?[book]:[]}}
  const title=searchKey(d.title),author=searchKey(d.author),q=title||author;if(q.length<3)return {books:[]};
  const field=title?'titleKey':'authorKey';
  const rows=await editions.where(field,'>=',q).where(field,'<=',q+'\uf8ff').orderBy(field).limit(24).get();
  return {books:rows.docs.map(x=>publicEdition(x.data())).filter(x=>x&&(!author||searchKey(x.author).includes(author))).slice(0,8)};
 }
 async function proposeOwnBook(request){
  const uid=await approved(request),id=request.data?.bookId;
  if(typeof id!=='string'||!id.length||id.length>1500||id.includes('/')||id==='.'||id==='..')fail('invalid-argument','Invalid book.');
  const access=await readAccess(request);
  if(!access.premiumFeatures.includes('cloudBackupAndSync'))fail('permission-denied','Cloud contributions require Premium.');
  const [pref,snap]=await Promise.all([db.doc('users/'+uid+'/preferences/communityCatalog').get(),db.doc('users/'+uid+'/books/'+id).get()]);
  if(pref.data()?.enabled!==true&&pref.data()?.selectedBook!==id)fail('failed-precondition','Community catalog participation is not enabled.');
  const raw=snap.data(),record=bibliographic(raw);if(!record?.title||!record.author||raw.demo===true)return {status:'ineligible'};
  if(request.data.expectedIsbn&&isbn13(request.data.expectedIsbn)!==record.isbn)fail('failed-precondition','Book changed. Refresh before contributing.');
  if(pref.data()?.enabled!==true&&pref.data()?.isbn!==record.isbn)fail('failed-precondition','Confirm this edition first.');
  // Anonymous deduplication. No account, library, private record identifiers,
  // personal photographs, notes, ratings, history, or prices enter this collection.
  const digest=createHash('sha256').update(JSON.stringify(record)).digest('hex'),ref=reviews.doc(digest);
  try{await ref.create({status:'underReview',record,createdAt:now()})}catch(e){
   if(e.code!==6&&e.code!=='already-exists')throw e;
   return {status:'alreadySubmitted'};
  }
  return {status:'underReview'};
 }
 async function review(request){
  assertProject();await ownerCheck(request);
  if(request.data?.action==='list'){
   const [pending,total]=await Promise.all([reviews.where('status','==','underReview').limit(15).get(),editions.where('status','==','verified').count().get()]);
   return {verified:total.data().count,items:pending.docs.map(d=>({id:d.id,record:bibliographic(d.data().record)})).filter(x=>x.record?.title&&x.record.author)};
  }
  if(request.data?.action==='queueStarter'){
   // Public edition confirmed against the publisher, independent of any personal library.
   const record={isbn:'9781982146702',title:'The Great Gatsby',author:'F. Scott Fitzgerald',format:'Mass market paperback',publisher:'Pocket Books',published:'2020-11-17'};
   const id=createHash('sha256').update(JSON.stringify(record)).digest('hex');
   try{await reviews.doc(id).create({record,status:'underReview',createdAt:now(),source:'https://www.simonandschuster.com/books/The-Great-Gatsby/F-Scott-Fitzgerald/9781982146702'})}
   catch(e){if(e.code!==6&&e.code!=='already-exists')throw e;return {status:'alreadySubmitted'}}
   return {status:'underReview'};
  }
  const id=request.data?.id;
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))fail('invalid-argument','Invalid catalog proposal.');
  const ref=reviews.doc(id),proposal=(await ref.get()).data();if(!proposal||proposal.status!=='underReview')fail('not-found','Review proposal unavailable.');
  const incoming=bibliographic(proposal.record);if(!incoming?.title||!incoming.author)fail('invalid-argument','Incomplete edition identity.');
  if(request.data.action==='reject'){await db.runTransaction(async tx=>{if((await tx.get(ref)).data()?.status!=='underReview')fail('failed-precondition','Proposal already reviewed.');tx.update(ref,{status:'rejected'})});return {status:'rejected'}}
  if(request.data.action!=='verify')fail('invalid-argument','Choose verify or reject.');
  const isbn=incoming.isbn,urls=[['openlibrary','https://openlibrary.org/api/books?bibkeys=ISBN:'+isbn+'&jscmd=data&format=json'],['google','https://www.googleapis.com/books/v1/volumes?q=isbn:'+isbn+'&maxResults=5']];
  const sources=await Promise.allSettled(urls.map(async ([provider,url])=>{
   const response=await fetcher(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000),redirect:'error'});
   return response.ok?[provider,providerRecord(provider,await response.json(),isbn)]:[provider,null];
  }));
  return db.runTransaction(async tx=>{
   const prior=(await tx.get(editions.doc(isbn))).data(),live=(await tx.get(ref)).data();
   if(live?.status!=='underReview')fail('failed-precondition','Proposal already reviewed.');
   // Never replace verified information. Flag conflicting submissions for separate review.
   let merged=mergeMissing(publicEdition(prior)||{isbn},incoming,'community',prior?.sources||{});
   for(const item of sources)if(item.status==='fulfilled'){
    const [provider,record]=item.value,addition=mergeMissing(merged.record,record,provider,merged.sources);
    merged={...addition,conflicts:[...merged.conflicts,...addition.conflicts]};
   }
   if(prior?.status==='verified'&&merged.conflicts.length){tx.set(ref,{status:'conflictReview',conflicts:merged.conflicts.slice(0,20)},{merge:true});return {status:'conflictReview'}}
   const record=merged.record;
   tx.set(editions.doc(isbn),{status:'verified',record,sources:merged.sources,titleKey:searchKey(record.title),authorKey:searchKey(record.author),updatedAt:now()});
   tx.set(ref,{status:'verified',conflicts:merged.conflicts.slice(0,20)},{merge:true});
   return {status:'verified'};
  });
 }
 return {lookup,proposeOwnBook,review};
}
module.exports={isbn13,bibliographic,providerCover,publicEdition,providerRecord,mergeMissing,service};
