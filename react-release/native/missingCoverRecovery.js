// A review-only recovery path. No discovery function writes a library.
import {coverKey,coverAllowed,directOpenLibrary} from "./providerPolicy";
import {coverISBN,isbnCover,qualityCover,applyOpenLibraryCover,retainedOpenLibraryDisplay} from "./openLibraryCovers";

export const COVER_REVIEW_BATCH=8;
const coverSubjectFields=["id","isbn","noISBN","asin","title","author","format","edition","publisher","published","cover","sourceId","catalogCoverApproved"];
export function sameCoverSubject(a,b){
 return !!a&&!!b&&coverSubjectFields.every(k=>a[k]===b[k]);
}
// Take the exact existing personal reference, not another ISBN result.
// A legacy ID/edition reference may be valid even without an ISBN.
export function retainedFoundCover(book,saved=book){
 if(book?.demo||saved?.demo||!sameCoverSubject(book,saved))return "";
 const url=retainedOpenLibraryDisplay(book,saved);
 return directOpenLibrary(url)?url:"";
}
export function retainedCoverApprovalPending(book){
 const url=retainedFoundCover(book);
 return !!url&&!(book.cover===url&&book.openLibraryCoverApprovedUrl===url);
}
export function foundCoverApprovalPending(book,flags){
 return flags?.openLibraryCoverDisplay===true&&retainedCoverApprovalPending(book);
}
export function coverPolicyKnown(flags){
 return typeof flags?.openLibraryCoverDisplay==="boolean"||Number.isSafeInteger(flags?.routerRevision);
}
// A text-only URL is not definitive proof that the book has a user-approved
// usable cover. Summary, health field and review list use these same rows.
export function coverAttentionRows(books,originalMissing,flags){
 const original=new Set(originalMissing||[]);
 return books.filter(b=>original.has(b)||coverNeedsReview(b,flags)||retainedCoverApprovalPending(b));
}
export function decodedRetainedCover(book,saved,loaded){
 const url=retainedFoundCover(book,saved);
 if(!url||!sameCoverSubject(book,loaded?.original)||loaded?.url!==url)return null;
 const {width,height}=loaded;
 // A visibly decoded retained image may be small; never treat a missing
 // 1x1 placeholder as artwork. New discovery still requires qualityCover.
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<=1||height<=1||width*height>48_000_000)return null;
 return {url,width,height,current:true};
}
export function mergeCurrentCoverChoices(current,alternates=[]){
 return [...new Map([...(current?[current]:[]),...alternates.filter(a=>a?.url&&a.url!==current?.url)]
  .map(x=>[x.url,x])).values()];
}
// Record the user's one-cover approval and normalize only the exact
// retained reference. Preserve crop, notes, owner settings, personal
// photographs and all other fields. No scan or display calls this writer.
export function approveRetainedFoundCover(current,original,loaded,flags){
 const hit=decodedRetainedCover(current,original,loaded);
 if(!hit||!foundCoverApprovalPending(current,flags))return current;
 return {...current,cover:hit.url,openLibraryCoverApprovedUrl:hit.url};
}
export function markExplicitOpenLibraryChoice(book,url){
 return book?.cover===url&&directOpenLibrary(url)?{...book,openLibraryCoverApprovedUrl:url}:book;
}
export function mergeAppliedCoverDraft(draft,original,applied){
 return sameCoverSubject(draft,original)?{...draft,cover:applied.cover,openLibraryCoverApprovedUrl:applied.openLibraryCoverApprovedUrl}:draft;
}
const heldKeys=new Set(["openArt","googleArt","publisherArt"]);
export function coverNeedsReview(book,flags){
  if(!book||book.demo===true)return false;
  const url=typeof book.cover==="string"?book.cover.trim():"";
  if(!url)return true;
  // A previously retained provider reference is missing to the reader only
  // when its actual source policy is known to hide it. Never classify a
  // personal image, local URI, or approved contribution as missing.
  const key=coverKey(url);
  return !book.catalogCoverApproved&&heldKeys.has(key)&&
    coverPolicyKnown(flags)&&flags?.[key]===false&&
    !coverAllowed(key,url,flags);
}
export function recoverableCover(book,flags){
  return !!book?.id&&!book.sourceId&&!book.catalogCoverApproved&&
    !!coverISBN(book)&&coverNeedsReview(book,flags);
}
export function reviewBatch(rows,flags,attempted=new Set()){
  const seen=new Set(attempted);
  return rows.filter(b=>{if(!recoverableCover(b,flags)||seen.has(b.id))return false;seen.add(b.id);return true;}).slice(0,COVER_REVIEW_BATCH);
}
export function validProposal(book,choice){
  if(!choice||!coverISBN(book)||!directOpenLibrary(choice.url)||!qualityCover(choice.width,choice.height))return false;
  return choice.url===isbnCover(book)||/^https:\/\/covers\.openlibrary\.org\/b\/id\/[1-9]\d*-L\.jpg\?default=false$/.test(choice.url);
}
export function approvedCoverChange(current,original,choice,flags){
  // Validate exactly the book that was reviewed, including fields that could
  // indicate a new edition. Only the user-approved cover and its layout fields
  // may change. A new personal photo or newly available source wins the race.
  if(!flags?.openLibraryCoverDisplay||!recoverableCover(current,flags)||
     !recoverableCover(original,flags)||!validProposal(original,choice)||
     ["id","isbn","noISBN","asin","title","author","format","edition","publisher","published","cover"]
       .some(k=>current[k]!==original[k]))return current;
  const next=applyOpenLibraryCover(current,original,choice.url);
  return next===current?current:markExplicitOpenLibraryChoice(next,choice.url);
}
