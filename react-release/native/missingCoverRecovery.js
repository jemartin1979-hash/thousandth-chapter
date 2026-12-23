// A review-only recovery path. No discovery function writes a library.
import {coverKey,coverAllowed,directOpenLibrary} from "./providerPolicy";
import {coverISBN,isbnCover,qualityCover,applyOpenLibraryCover} from "./openLibraryCovers";

export const COVER_REVIEW_BATCH=8;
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
    (typeof flags?.openLibraryCoverDisplay==="boolean"||Number.isSafeInteger(flags?.routerRevision))&&flags?.[key]===false&&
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
  return applyOpenLibraryCover(current,original,choice.url);
}
