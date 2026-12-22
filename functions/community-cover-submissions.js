'use strict';
const {createHash}=require('node:crypto');
const MAX_INPUT_BYTES=68000,MAX_ART_BYTES=42000,MAX_DIM=640,MAX_DAILY=10,PAGE=15;
const prefix='data:image/jpeg;base64,';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const artDigest=x=>createHash('sha256').update(x).digest('hex');
const validId=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const memberActions=new Set(['submitCatalogCover','catalogCoverStatus','listMyCatalogCovers','withdrawCatalogCover']);
const ownerActions=new Set(['listSubmittedCovers','submittedCoverDetails','approveSubmittedCover','rejectSubmittedCover','removeSubmittedCover']);
function checkedJPEG(value,max=MAX_ART_BYTES){
 if(typeof value!=='string'||value.length>prefix.length+4*Math.ceil(max/3)||!value.startsWith(prefix))return null;
 const b64=value.slice(prefix.length);
 if(!b64||b64.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))return null;
 const bytes=Buffer.from(b64,'base64');
 if(bytes.length<32||bytes.length>max||bytes.toString('base64')!==b64||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes.at(-2)!==255||bytes.at(-1)!==217)return null;
 return bytes;
}
function normalizeArtwork(value){
 const bytes=checkedJPEG(value,MAX_INPUT_BYTES);
 if(!bytes)throw Error('Invalid JPEG.');
 // Decode under strict resource limits and re-encode from pixels, discarding
 // all EXIF, comments, metadata, trailing data and non-image content.
 const jpeg=require('jpeg-js');
 const decoded=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:.5,maxMemoryUsageInMB:48,tolerantDecoding:false});
 if(!decoded||!Number.isInteger(decoded.width)||!Number.isInteger(decoded.height)||decoded.width<32||decoded.height<32||decoded.width>MAX_DIM||decoded.height>MAX_DIM||decoded.data.length!==decoded.width*decoded.height*4)throw Error('Invalid cover dimensions.');
 for(const quality of [77,66,55,44]){
  const out=jpeg.encode({width:decoded.width,height:decoded.height,data:decoded.data},quality).data;
  if(out.length<=MAX_ART_BYTES)return prefix+Buffer.from(out).toString('base64');
 }
 throw Error('Cover too large.');
}
const activeSubmission=(edition,id)=>validId(id)&&edition?.status==='verified'&&edition?.sources?.cover==='owner-approved-submission'&&edition?.approvedCover?.submissionId===id;
function approvedArtwork(edition){
 const value=edition?.record?.cover,marker=edition?.approvedCover;
 return activeSubmission(edition,marker?.submissionId)&&validId(marker?.submissionId)&&validId(marker?.digest)&&checkedJPEG(value)&&artDigest(value)===marker.digest?value:'';
}
function service({db,allowSharedCovers=false,HttpsError,ownerCheck,ownerUid,approved,readAccess,documentId=()=> '__name__',now=Date.now,normalize=normalizeArtwork,bibliographic,isbn13,compatibleEdition,proposalKey,publicEdition}){
 const fail=(code,message)=>{throw new HttpsError(code,message)};
 const submissions=db.collection('ttcCatalogCoverReviewV1'),editions=db.collection('ttcCatalogEditionsV1'),metadata=db.collection('ttcCatalogReviewV1');
 const ownerKey=uid=>digest(['catalog-cover-contributor-v1',uid]);
 const key=(uid,isbn)=>digest(['catalog-cover-slot-v1',ownerKey(uid),isbn]);
 const publicItem=(id,p,withImage=false)=>({id,record:p.record,status:p.status,revision:p.revision,updatedAt:p.updatedAt,...(withImage&&p.status==='underReview'&&checkedJPEG(p.image)?{image:p.image}:{})});
 function checkIsbn(value){const isbn=isbn13(value);if(!isbn)fail('invalid-argument','Valid edition ISBN required.');return isbn}
 function checkId(value){if(!validId(value))fail('invalid-argument','Invalid cover submission.');return value}
 function revision(id,p,edition){return digest([id,p.revision,p.status,bibliographic(edition?.record),edition?.record?.cover?artDigest(edition.record.cover):'',edition?.sources?.cover||'',edition?.approvedCover?.submissionId||''])}
 async function page(query,after,withImage){
  if(after)checkId(after);
  query=query.orderBy(documentId());
  if(after)query=query.startAfter(after);
  const snap=await query.limit(PAGE+1).get(),docs=snap.docs.slice(0,PAGE);
  return {items:docs.map(d=>publicItem(d.id,d.data(),withImage)),next:snap.docs.length>PAGE?docs.at(-1).id:''};
 }
 async function member(request){
  const uid=await approved(request),d=request.data||{},action=d.action,submitter=ownerKey(uid);
  if(action==='submitCatalogCover'&&allowSharedCovers!==true)fail('failed-precondition','Shared catalog covers are paused.');
  if(action==='listMyCatalogCovers')return page(submissions.where('submitter','==',submitter),d.after,false);
  const isbn=checkIsbn(d.isbn),id=key(uid,isbn),ref=submissions.doc(id),editionRef=editions.doc(isbn);
  if(action==='catalogCoverStatus'){
   const p=(await ref.get()).data();
   if(!p)return {status:'none'};
   return publicItem(id,p);
  }
  if(action==='withdrawCatalogCover'){
   return db.runTransaction(async tx=>{
    const p=(await tx.get(ref)).data();if(!p)return {status:'withdrawn'};
    if(p.submitter!==submitter||d.expected!==p.revision)fail('aborted','Cover submission changed. Reload it.');
    const edition=(await tx.get(editionRef)).data();
    if(activeSubmission(edition,id)){
     const next={...edition,record:{...edition.record},sources:{...edition.sources},updatedAt:now()};
     delete next.record.cover;delete next.sources.cover;delete next.approvedCover;tx.set(editionRef,next);
    }
    tx.delete(ref);return {status:'withdrawn'};
   });
  }
  if(action!=='submitCatalogCover')fail('invalid-argument','Invalid cover action.');
  if(d.confirmedCatalogUse!==true||typeof d.coverBookId!=='string'||!d.coverBookId||d.coverBookId.length>512||d.coverBookId.includes('/')||['.','..'].includes(d.coverBookId))fail('invalid-argument','Confirm submission for catalog review.');
  const access=await readAccess(request);
  if(!access.canChangeBooks||!access.premiumFeatures?.includes('cloudBackupAndSync'))fail('permission-denied','An active cloud library is required for cover submissions.');
  let image;
  try{image=normalize(d.image)}catch{fail('invalid-argument','Choose a valid, cropped front-cover JPEG.')}
  if(!checkedJPEG(image))fail('invalid-argument','Invalid resized cover.');
  const imageHash=artDigest(image),bookRef=db.doc('users/'+uid+'/books/'+d.coverBookId),quota=db.doc('ttcCatalogCoverQuotaV1/'+submitter);
  return db.runTransaction(async tx=>{
   // Read the actual account's book inside the transaction. Trust neither a
   // client's metadata nor a request claiming that a different ISBN is theirs.
   const raw=(await tx.get(bookRef)).data(),record=bibliographic(raw),p=(await tx.get(ref)).data();
   if(!record?.title||!record.author||record.isbn!==isbn||raw.demo||raw.sourceId||!d.title||!d.author||!compatibleEdition(record,bibliographic({isbn,title:d.title,author:d.author})))fail('failed-precondition','Sync the matching saved book before submitting a cover.');
   const edition=(await tx.get(editionRef)).data(),metadataRef=metadata.doc(proposalKey(record)),existingProposal=(await tx.get(metadataRef)).data();
   if(activeSubmission(edition,id))fail('failed-precondition','Withdraw your currently published cover before submitting a replacement.');
   if(p?.status==='underReview'&&p.imageHash===imageHash&&proposalKey(p.record)===proposalKey(record))return {status:'underReview',revision:p.revision};
   const limit=(await tx.get(quota)).data(),day=new Date(now()).toISOString().slice(0,10),count=limit?.day===day?Number(limit.count)||0:0;
   if(count>=MAX_DAILY)fail('resource-exhausted','Daily cover submission limit reached. Try again tomorrow.');
   const stamp=now(),rev=digest([id,imageHash,proposalKey(record),stamp,Number(p?.sequence)||0]);
   tx.set(quota,{day,count:count+1});
   tx.set(ref,{record,status:'underReview',submitter,image,imageHash,revision:rev,sequence:(Number(p?.sequence)||0)+1,updatedAt:stamp,consentVersion:1});
   // If the edition is not verified, queue its public details for review as
   // well. Never set a verified edition from a cover contribution.
   const verified=publicEdition(edition);
   if(!compatibleEdition(verified,record)&&!existingProposal)tx.set(metadataRef,{record,status:'underReview',confirmations:[],createdAt:stamp,conflicting:!!edition});
   return {status:'underReview',revision:rev};
  });
 }
 async function owner(request){
  if(!ownerUid||request.auth?.uid!==ownerUid)fail('permission-denied','Catalog owner required.');
  await ownerCheck(request);
  const d=request.data||{},action=d.action;
  if(action==='approveSubmittedCover'&&allowSharedCovers!==true)fail('failed-precondition','Shared catalog covers are paused.');
  if(action==='listSubmittedCovers'){
   if(!['pending','published'].includes(d.stage))fail('invalid-argument','Choose a review queue.');
   return page(submissions.where('status','==',d.stage==='pending'?'underReview':'approved'),d.after,d.stage==='pending');
  }
  const id=checkId(d.id),ref=submissions.doc(id);
  if(action==='submittedCoverDetails'){
   const p=(await ref.get()).data();if(!p)fail('not-found','Cover submission unavailable.');
   const edition=(await editions.doc(p.record.isbn).get()).data(),verified=publicEdition(edition);
   return {item:publicItem(id,p,true),verified,canApprove:allowSharedCovers===true&&p.status==='underReview'&&compatibleEdition(verified,p.record),active:activeSubmission(edition,id),revision:revision(id,p,edition)};
  }
  return db.runTransaction(async tx=>{
   const p=(await tx.get(ref)).data();if(!p)fail('not-found','Cover submission unavailable.');
   const editionRef=editions.doc(p.record.isbn),edition=(await tx.get(editionRef)).data(),verified=publicEdition(edition);
   if(d.expected!==revision(id,p,edition))fail('aborted','Edition or cover changed. Reopen review.');
   if(action==='rejectSubmittedCover'){
    if(p.status!=='underReview')fail('failed-precondition','Cover already reviewed.');
    const next={...p,status:'rejected',updatedAt:now()};delete next.image;delete next.imageHash;tx.set(ref,next);return {status:'rejected'};
   }
   if(action==='removeSubmittedCover'){
    if(p.status!=='approved'||!activeSubmission(edition,id))fail('failed-precondition','Cover is not currently published.');
    const next={...edition,record:{...edition.record},sources:{...edition.sources},updatedAt:now()};
    delete next.record.cover;delete next.sources.cover;delete next.approvedCover;tx.set(editionRef,next);
    tx.set(ref,{...p,status:'removed',updatedAt:now()});return {status:'removed'};
   }
   if(action!=='approveSubmittedCover'||p.status!=='underReview'||!compatibleEdition(verified,p.record))fail('failed-precondition','Verify the matching edition before approving this cover.');
   if(!checkedJPEG(p.image)||artDigest(p.image)!==p.imageHash||p.consentVersion!==1)fail('failed-precondition','Image cannot be verified.');
   const replacing=!!verified.cover&&verified.cover!==p.image;
   if(replacing&&d.replaceExisting!==true)fail('failed-precondition','Explicitly confirm replacing the current catalog cover.');
   const previous=edition.approvedCover?.submissionId;
   let previousRef,previousDoc;
   if(validId(previous)&&previous!==id){previousRef=submissions.doc(previous);previousDoc=(await tx.get(previousRef)).data();}
   // The only path publishing submitted image pixels. The edition and
   // approval receipt update atomically; private account/hash never joins it.
   tx.set(editionRef,{...edition,record:{...edition.record,cover:p.image},sources:{...edition.sources,cover:'owner-approved-submission'},approvedCover:{submissionId:id,digest:p.imageHash},updatedAt:now()});
   const next={...p,status:'approved',updatedAt:now()};delete next.image;delete next.imageHash;tx.set(ref,next);
   if(previousDoc?.status==='approved')tx.set(previousRef,{...previousDoc,status:'replaced',updatedAt:now()});
   return {status:'approved'};
  });
 }
 return {member,owner};
}
module.exports={checkedJPEG,normalizeArtwork,approvedArtwork,activeSubmission,memberActions,ownerActions,service,MAX_ART_BYTES};
