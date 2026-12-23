'use strict';
const {createHash}=require('node:crypto');
const coverSubmissions=require('./community-cover-submissions');
const FIELDS=['isbn','title','author','genre','format','publisher','published','pages','narrator','durationMinutes','series','boxedSet','volume','language','edition'];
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
  const audio=typeof raw.format==='string'&&/audio/i.test(raw.format);
  if(audio?key==='pages':['narrator','durationMinutes'].includes(key))continue;
  if(key==='pages'||key==='durationMinutes'){
   const n=Number(raw[key]);if(Number.isSafeInteger(n)&&n>0&&n<=100000)record[key]=n;
   continue;
  }
  const value=key==='genre'&&Array.isArray(raw.genres)?raw.genres.filter(x=>typeof x==='string').slice(0,12).join(', '):raw[key];
  const v=tidy(typeof value==='number'&&Number.isFinite(value)?String(value):value,key==='title'||key==='author'?400:250);if(v&&!/(?:@|https?:\/\/|www\.|data:|(?:\d[ .()-]*){10})/i.test(v))record[key]=v;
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
// Owner must approve the exact public Open Library image shown in review.
// The medium and large sizes of the same provider cover share an identity.
function referenceCover(value,isbn){
 const cover=providerCover(value,'openlibrary');
 if(!cover)return '';
 const path=new URL(cover).pathname;
 const match=path.match(/^\/b\/(id|isbn)\/([0-9X]+)-[SML]\.jpg$/i);
 if(!match||match[1]==='isbn'&&isbn13(match[2])!==isbn)return '';
 return 'https://covers.openlibrary.org/b/'+match[1]+'/'+match[2];
}
function publicEdition(doc){
 if(doc?.status!=='verified')return null;
 const book=bibliographic(doc.record);if(!book?.title||!book.author)return null;
 const submitted=coverSubmissions.approvedArtwork(doc);
 if(submitted){book.cover=submitted;book.catalogCoverApproved=true}
 else{const cover=providerCover(doc.record?.cover,doc.sources?.cover);if(cover)book.cover=cover;}
 return book;
}
// Filter only the outgoing projection. Do not edit records or infer sources
// from a shared ISBN, title, owner, or author.
function readerEdition(doc,flags,allowSharedCovers=false){
 const book=publicEdition(doc);
 // Suppress publication only. Keep private photos and internal review history.
 if(book?.catalogCoverApproved&&allowSharedCovers!==true){delete book.cover;delete book.catalogCoverApproved}
 if(!book||!flags)return book;
 for(const field of Object.keys(book)){
  if(field==='isbn'||field==='catalogCoverApproved')continue;
  if(field==='cover'){
   if(!book.catalogCoverApproved&&((doc.sources?.cover==='google'&&!flags.googleArt)||
      (doc.sources?.cover==='openlibrary'&&!flags.openArt)))delete book.cover;
  }else if((doc.sources?.[field]==='google'&&!flags.google)||
    (doc.sources?.[field]==='openlibrary'&&!flags.open))delete book[field];
 }
 return book.title&&book.author?book:null;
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
function publicFeedRecord(data,isbn){
 for(const entry of data?.feed?.entry||[]){
  const values=name=>(entry['dc$'+name]||[]).map(x=>tidy(x.$t)).filter(Boolean);
  const ids=values('identifier').filter(x=>/^ISBN:/i.test(x)).map(x=>isbn13(x.slice(5)));
  if(!ids.includes(isbn))continue;
  const record=bibliographic({isbn,title:values('title')[0],author:values('creator').join(', '),
   published:values('date')[0],publisher:values('publisher').join(', '),genre:values('subject').join(', ')});
  const image=entry.link?.find(x=>x.rel==='http://schemas.google.com/books/2008/thumbnail');
  const cover=providerCover(String(image?.href||'').replace(/^http:/i,'https:'),'google');
  if(cover)record.cover=cover;
  return record;
 }
 return null;
}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const confirmationsRequired=5;
function compatibleEdition(a,b){
 if(!a||!b||a.isbn!==b.isbn||searchKey(a.title)!==searchKey(b.title)||searchKey(a.author)!==searchKey(b.author))return false;
 return ['pages','durationMinutes','format','edition','language','volume','narrator'].every(k=>
  !a[k]||!b[k]||searchKey(String(a[k]))===searchKey(String(b[k])));
}
function proposalKey(record){
 // Require agreement on the whole normalized submission, not just the ISBN.
 const normalized=Object.entries(record).map(([k,v])=>[k,typeof v==='string'?v.normalize('NFKC').toLowerCase():v]);
 return digest(normalized);
}
function service({db,allowSharedCovers=false,providerPolicy,HttpsError,project,ownerCheck,ownerUid,accountFor,readAccess,fetcher=fetch,now=Date.now,documentId,normalizeCover}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const editions=db.collection('ttcCatalogEditionsV1'),reviews=db.collection('ttcCatalogReviewV1');
 const assertProject=()=>{if(project()!=='thousandth-chapter-dev')fail('failed-precondition','Development catalog only.')};
 async function approved(request){assertProject();const uid=request.auth?.uid;if(!uid||request.auth.token?.email_verified!==true||(await db.doc('approvedUsers/'+uid).get()).data()?.enabled!==true)fail('permission-denied','Verified approved account required.');return uid}
 const openEdition=require('./open-editions').create({normalize:isbn13,fetcher,now,db});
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
  if(d.openISBN!==undefined){
   if(!providerPolicy||d.openISBN!==true||!isbn||d.isbn!==isbn||(Object.hasOwn(d,'router')&&d.router!==1)||Object.keys(d).some(k=>!['isbn','freeVersion','openISBN','router'].includes(k)))
    fail('invalid-argument','Only a canonical ISBN is supported.');
   return openEdition(isbn,providerPolicy,d.router===1);
  }
  const flags=providerPolicy?(await providerPolicy()).flags:null;
  if(flags&&!flags.catalog)return {books:[]};
  if(isbn){const book=readerEdition((await editions.doc(isbn).get()).data(),flags,allowSharedCovers);return {books:book?[book]:[]}}
  const title=searchKey(d.title),author=searchKey(d.author),q=title||author;if(q.length<3)return {books:[]};
  const field=title?'titleKey':'authorKey';
  const rows=await editions.where(field,'>=',q).where(field,'<=',q+'\uf8ff').orderBy(field).limit(24).get();
  return {books:rows.docs.map(x=>readerEdition(x.data(),flags,allowSharedCovers)).filter(x=>x&&(!author||searchKey(x.author).includes(author))).slice(0,8)};
 }
 const roleRef=uid=>db.doc('ttcCatalogRolesV1/'+uid);
 async function access(request){
  const uid=await approved(request);
  if(ownerUid===uid){await ownerCheck(request);return {trusted:true,owner:true}}
  const role=(await roleRef(uid).get()).data();
  return {trusted:role?.trusted===true,owner:false};
 }
 async function manageRole(request){
  await ownerCheck(request);
  const {uid,email,action,trusted}=request.data;
  if(typeof uid!=='string'||!uid||uid.includes('/')||uid===ownerUid||uid.length>128)fail('invalid-argument','Choose a reader account.');
  const ref=roleRef(uid);
  if(action==='getRole')return {trusted:(await ref.get()).data()?.trusted===true};
  if(typeof trusted!=='boolean')fail('invalid-argument','Specify a role.');
  const target=await accountFor(uid);
  if(!target?.email||target.email.toLowerCase()!==String(email||'').toLowerCase())fail('failed-precondition','Account changed.');
  if(trusted&&(target.disabled||!target.emailVerified||(await db.doc('approvedUsers/'+uid).get()).data()?.enabled!==true))
   fail('permission-denied','Active, verified reader required.');
  await ref.set({trusted,changedAt:now()});
  return {trusted};
 }
 async function contribute(request,editionsInput){
  const {trusted,owner}=await access(request),uid=request.auth.uid;
  if(!Array.isArray(editionsInput)||!editionsInput.length||editionsInput.length>20||JSON.stringify(editionsInput).length>100000)
   fail('invalid-argument','Expected a small batch of editions.');
  const matches=Array(editionsInput.length).fill(null),unique=new Map();
  for(const [index,item] of editionsInput.entries()){
   if(!item||typeof item!=='object'||Array.isArray(item)||item.demo||item.noISBN||item.sourceId)continue;
   const record=bibliographic(item);
   if(!record?.title||!record.author||!searchKey(record.title)||!searchKey(record.author))continue;
   const id=proposalKey(record);
   if(!unique.has(id))unique.set(id,{record,indexes:[]});
   unique.get(id).indexes.push(index);
  }
  // An unchanged pending batch only needs a single indexed query. In
  // particular, an empty result should not cost two reads per edition.
  if(request.data.checkOnly===true){
   const ids=[...new Set([...unique.values()].map(item=>item.record.isbn))];
   if(ids.length){
    const rows=await editions.where('record.isbn','in',ids).get();
    const live=new Map(rows.docs.map(doc=>[doc.id,publicEdition(doc.data())]));
    for(const {record,indexes} of unique.values())if(compatibleEdition(live.get(record.isbn),record))
     for(const index of indexes)matches[index]=record.isbn;
   }
   return {processed:editionsInput.length,matches};
  }
  // The five confirmation slots are private and scoped to one proposition.
  // A replay or another copy from the same account cannot cast a second vote.
  // Never store an account ID, private copy key, rating, photo or submitted URL.
  async function consider([id,{record,indexes}]){
   const ref=reviews.doc(id),edition=editions.doc(record.isbn);
   const linked=await db.runTransaction(async tx=>{
    const prior=(await tx.get(edition)).data(),live=publicEdition(prior);
    if(live&&compatibleEdition(live,record))return true;
    const old=(await tx.get(ref)).data();
    if(old?.status==='rejected'||old?.status==='conflictReview')return false;
    if(old?.status==='verified')return false;
    const canPublish=trusted&&(owner||(await tx.get(roleRef(uid))).data()?.trusted===true);
    const votes=new Set(old?.confirmations||[]);
    const signature=digest(['catalog-confirmation-v1',id,uid]);
    const complete=!!record.format&&!!(/audio/i.test(record.format)?record.durationMinutes:record.pages);
    const repeat=votes.has(signature);
    if(complete&&votes.size<confirmationsRequired)votes.add(signature);
    if(!prior&&(canPublish||complete&&votes.size>=confirmationsRequired)){
     const via=canPublish?'trusted':'consensus';
     const sources=Object.fromEntries(Object.keys(record).map(k=>[k,via]));
     tx.set(edition,{status:'verified',record,sources,titleKey:searchKey(record.title),authorKey:searchKey(record.author),updatedAt:now()});
     tx.set(ref,{record,status:'verified',decision:via,createdAt:old?.createdAt||now(),reviewedAt:now()});
     return true;
    }
    // A conflicting ISBN must never replace an established edition.
    if(!old||complete&&!repeat&&votes.size>(old.confirmations||[]).length)
     tx.set(ref,{status:'underReview',record,confirmations:[...votes],createdAt:old?.createdAt||now(),conflicting:!!prior});
    return false;
   });
   if(linked)for(const i of indexes)matches[i]=record.isbn;
  }
  const entries=[...unique];
  for(let i=0;i<entries.length;i+=4)await Promise.all(entries.slice(i,i+4).map(consider));
  return {processed:editionsInput.length,matches};
 }
 const coverService=coverSubmissions.service({db,allowSharedCovers,HttpsError,ownerCheck,ownerUid,approved,readAccess,now,documentId,normalize:normalizeCover,bibliographic,isbn13,compatibleEdition,proposalKey,publicEdition});
 async function proposeOwnBook(request){
  if(coverSubmissions.memberActions.has(request.data?.action))return coverService.member(request);
  if(request.data?.editions!==undefined)return contribute(request,request.data.editions);
  const uid=await approved(request),id=request.data?.bookId;
  // Backwards compatibility for older clients suggesting one saved copy.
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
  assertProject();
  const action=request.data?.action;
  if(coverSubmissions.ownerActions.has(action))return coverService.owner(request);
  if(action==='setRole'||action==='getRole')return manageRole(request);
  if(action==='access')return access(request);
  // The private owner console and reviewer privileges are separate.
  const delegate=ownerUid&&request.auth?.uid!==ownerUid;
  if(delegate){
   if(!(await access(request)).trusted||!['list','verify','reject'].includes(action))
    fail('permission-denied','Catalog reviewer access required.');
  }else await ownerCheck(request);
  async function assertReviewer(tx){
   if(delegate&&(await tx.get(roleRef(request.auth.uid))).data()?.trusted!==true)
    fail('permission-denied','Reviewer access changed.');
  }
  if(request.data?.action==='list'){
   const [pending,total]=await Promise.all([reviews.where('status','==','underReview').limit(15).get(),editions.where('status','==','verified').count().get()]);
   return {coverReviewVersion:2,verified:total.data().count,items:pending.docs.map(d=>({id:d.id,record:bibliographic(d.data().record),count:d.data().confirmations?.length||0,conflicting:d.data().conflicting===true})).filter(x=>x.record?.title&&x.record.author)};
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
  // Owner-only corrections: compare the exact proposal and edition seen in the editor.
  if(action==='editReview'||action==='publishCorrection'){
   if(!ownerUid||request.auth?.uid!==ownerUid)fail('permission-denied','Owner required.');
   return db.runTransaction(async tx=>{
    const pending=(await tx.get(ref)).data();
    if(pending?.status!=='underReview')fail('failed-precondition','Already reviewed.');
    const submitted=bibliographic(pending.record);
    if(!submitted?.title||!submitted.author)fail('failed-precondition','Incomplete proposal.');
    const prior=(await tx.get(editions.doc(submitted.isbn))).data();
    const verified=publicEdition(prior);
    if(prior&&!verified)fail('failed-precondition','Edition unavailable.');
    const revision=digest([id,submitted,verified]);
    if(action==='editReview')return {submitted,verified,revision};
    const {record:input,expected}=request.data;
    if(expected!==revision)fail('aborted','Catalog changed. Reopen the review.');
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!FIELDS.includes(k)))
     fail('invalid-argument','Only public edition fields are permitted.');
    const record=bibliographic(input);
    if(!record?.title||!record.author||!searchKey(record.title)||!searchKey(record.author))
     fail('invalid-argument','Check title, author and ISBN.');
    for(const [k,v] of Object.entries(input)){
     if(typeof v!=='string'&&typeof v!=='number')fail('invalid-argument','Invalid field type.');
     if(k!=='isbn'&&String(v).trim()&&String(record[k]??'')!==String(v).trim().replace(/\s+/g,' '))
      fail('invalid-argument','Check '+k+' for invalid or private details.');
    }
    const target=editions.doc(record.isbn),moved=record.isbn!==submitted.isbn;
    if(moved&&(await tx.get(target)).data())fail('already-exists','Corrected ISBN already exists.');
    const sources={};
    const keepSubmitted=!moved&&verified?.catalogCoverApproved===true&&compatibleEdition(record,verified);
    if(!moved&&verified?.cover&&(!verified.catalogCoverApproved||keepSubmitted))record.cover=verified.cover;
    let removedRef,removedDoc;
    if(!moved&&verified?.catalogCoverApproved&&!keepSubmitted){
     removedRef=db.collection('ttcCatalogCoverReviewV1').doc(prior.approvedCover.submissionId);
     removedDoc=(await tx.get(removedRef)).data();
    }
    for(const k of Object.keys(record))sources[k]=!moved&&verified?.[k]===record[k]&&prior?.sources?.[k]||'owner';
    tx.set(target,{status:'verified',record,sources,...(keepSubmitted?{approvedCover:prior.approvedCover}:{}),titleKey:searchKey(record.title),authorKey:searchKey(record.author),updatedAt:now()});
    if(removedDoc?.status==='approved')tx.set(removedRef,{...removedDoc,status:'removed',updatedAt:now()});
    // Audit records contain metadata, never a duplicate of a submitted image
    // that could outlive revocation. Approved art remains only on the edition.
    const previousAudit=verified?{...verified}:null,approvedAudit={...record};
    if(previousAudit?.catalogCoverApproved){delete previousAudit.cover;delete previousAudit.catalogCoverApproved;}
    if(keepSubmitted)delete approvedAudit.cover;
    tx.update(ref,{status:'verified',decision:'ownerCorrection',reviewedAt:now(),confirmations:[],approvedRecord:approvedAudit,previousEdition:previousAudit});
    return {status:'verified',isbn:record.isbn};
   });
  }
  if(request.data.action==='reject'){await db.runTransaction(async tx=>{await assertReviewer(tx);if((await tx.get(ref)).data()?.status!=='underReview')fail('failed-precondition','Proposal already reviewed.');tx.update(ref,{status:'rejected',confirmations:[],reviewedAt:now()})});return {status:'rejected'}}
  if(request.data.action!=='verify')fail('invalid-argument','Choose verify or reject.');
  const isbn=incoming.isbn,approval=request.data.coverApproval;
  // Old clients and details-only approvals must never publish an unseen new
  // cover. Existing verified cover art remains intact.
  let selectedReference='';
  if(approval!==undefined&&approval!=='omit'){
   if(delegate||!ownerUid||request.auth?.uid!==ownerUid)fail('permission-denied','Only the catalog owner can approve a cover.');
   if(!approval||typeof approval!=='object'||Array.isArray(approval)||Object.keys(approval).length!==2||approval.source!=='openlibrary'||typeof approval.url!=='string'||approval.url.length>512)
    fail('invalid-argument','Choose the displayed public cover reference.');
   selectedReference=referenceCover(approval.url,isbn);
   if(!selectedReference)fail('invalid-argument','Invalid public cover reference.');
  }
  const policy=providerPolicy?await providerPolicy():null;
  const flags=policy?.flags;
  if(selectedReference&&flags&&!(flags.open&&flags.openArt))fail('failed-precondition','Open Library cover approval is disabled.');
  const urls=[['openlibrary','https://openlibrary.org/api/books?bibkeys=ISBN:'+isbn+'&jscmd=data&format=json'],
   ['google','https://books.google.com/books/feeds/volumes?alt=json&q=isbn%3A'+isbn+'&max-results=5']];
  const enabled=urls.filter(([name])=>!flags||(name==='google'?flags.google&&flags.enrich:flags.open&&(flags.enrich||selectedReference)));
  const sources=await Promise.allSettled(enabled.map(async ([provider,url])=>{
   const response=await fetcher(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000),redirect:'error'});
   if(!response.ok)return [provider,null];
   const data=await response.json();
   const record=provider==='google'?publicFeedRecord(data,isbn):providerRecord(provider,data,isbn);
   const ids=provider==='openlibrary'?data?.['ISBN:'+isbn]?.identifiers:null;
   const exact=!!ids&&[...(Array.isArray(ids.isbn_13)?ids.isbn_13:[]),...(Array.isArray(ids.isbn_10)?ids.isbn_10:[])].some(id=>isbn13(id)===isbn);
   return [provider,record,exact];
  }));
  let approvedCover='';
  if(selectedReference){
   const match=sources.find(item=>item.status==='fulfilled'&&item.value[0]==='openlibrary'&&item.value[2]&&compatibleEdition(item.value[1],incoming)&&referenceCover(item.value[1]?.cover,isbn)===selectedReference);
   if(!match)fail('failed-precondition','The preview no longer matches the edition or the source is unavailable. Reopen the cover review.');
   approvedCover=providerCover(match.value[1].cover,'openlibrary');
  }
  return db.runTransaction(async tx=>{
   await assertReviewer(tx);
   if(policy&&enabled.length&&(await providerPolicy(tx)).revision!==policy.revision)
    fail('aborted','Provider settings changed. Refresh the review.');
   const prior=(await tx.get(editions.doc(isbn))).data(),live=(await tx.get(ref)).data();
   if(live?.status!=='underReview')fail('failed-precondition','Proposal already reviewed.');
   // Never replace verified information. Flag conflicting submissions for separate review.
   let merged=mergeMissing(publicEdition(prior)||{isbn},incoming,'community',prior?.sources||{});
   for(const item of sources)if(item.status==='fulfilled'&&(!flags||flags.enrich)){
    const [provider,record]=item.value;
    // Do not attach a provider's cover or extra fields to a different title.
    if(record&&(!compatibleEdition(record,merged.record))){
     if(record.title)merged.conflicts.push({field:'title',value:record.title,source:provider});
     continue;
    }
    const metadata=record?{...record}:record;
    if(metadata)delete metadata.cover;
    const addition=mergeMissing(merged.record,metadata,provider,merged.sources);
    merged={...addition,conflicts:[...merged.conflicts,...addition.conflicts]};
   }
   if(prior&&(!compatibleEdition(publicEdition(prior),incoming)||merged.conflicts.some(c=>c.source==='community'))){tx.set(ref,{status:'conflictReview',confirmations:[],conflicts:merged.conflicts.slice(0,20)},{merge:true});return {status:'conflictReview'}}
   const record=merged.record;
   const keepSubmitted=record.catalogCoverApproved===true&&coverSubmissions.approvedArtwork(prior)===record.cover;
   delete record.catalogCoverApproved;
   if(approvedCover){
    // No silent replacement, including previously verified Google covers.
    if(record.cover&&referenceCover(record.cover,isbn)!==selectedReference)
     fail('failed-precondition','This edition already has a different verified cover.');
    if(!compatibleEdition(record,incoming))fail('failed-precondition','Edition changed before cover approval.');
    record.cover=approvedCover;merged.sources.cover='openlibrary';
   }
   if(/audio/i.test(record.format||'')){delete record.pages;delete merged.sources.pages}
   else for(const k of ['durationMinutes','narrator']){delete record[k];delete merged.sources[k]}
   tx.set(editions.doc(isbn),{status:'verified',record,sources:merged.sources,...(keepSubmitted?{approvedCover:prior.approvedCover}:{}),titleKey:searchKey(record.title),authorKey:searchKey(record.author),updatedAt:now()});
   tx.set(ref,{status:'verified',decision:'manual',coverDecision:approvedCover?'approvedPublicReference':'detailsOnly',reviewedAt:now(),confirmations:[],conflicts:merged.conflicts.slice(0,20)},{merge:true});
   return {status:'verified',coverApproved:!!approvedCover};
  });
 }
 return {lookup,proposeOwnBook,review};
}
module.exports={readerEdition,compatibleEdition,proposalKey,isbn13,bibliographic,publicFeedRecord,providerCover,publicEdition,providerRecord,mergeMissing,service};
