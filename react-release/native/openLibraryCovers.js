// Cover-only, user-initiated Open Library discovery. Keep metadata policy
// independent; never copy provider pixels into a personal or shared catalog.
import {cleanISBN,validISBN,normISBN} from "../port/core";
import {coverKey,coverAllowed,directOpenLibrary,parseOpenLibraryImage} from "./providerPolicy";

export const COVER_ORIGIN="https://covers.openlibrary.org";
const EDITION_ORIGIN="https://openlibrary.org";
const POSITIVE_TTL=60*60*1000, NEGATIVE_TTL=60*1000;
const MAX_REQUESTS=40, WINDOW=5*60*1000, MAX_ACTIVE=3, MAX_CHOICES=5;
export function coverISBN(book){
  const input=String(book?.isbn||"").trim();
  if(!/^[0-9Xx -]+$/.test(input))return "";
  const raw=cleanISBN(input);
  return !book?.noISBN&&validISBN(raw)?normISBN(raw):"";
}
export function isbnCover(book){
  const isbn=coverISBN(book);
  return isbn?COVER_ORIGIN+"/b/isbn/"+isbn+"-L.jpg?default=false":"";
}
// The text provider already returns the exact edition key; no new metadata
// lookup, work-level image, arbitrary URL, or guessed ISBN is needed.
export function editionSearchCover(book){
  const key=book?.editionKey;
  if(typeof key!=="string"||!/^\/books\/OL[1-9]\d*M$/.test(key)||
    book.referenceURL!==EDITION_ORIGIN+key)return "";
  return COVER_ORIGIN+"/b/olid/"+key.slice(7)+"-L.jpg?default=false";
}
// Track per visible page by the actual permitted lookup identity, not just
// title. Late edition provenance may add a new valid URL to a row whose
// ISBN lookup missed; unchanged URLs and already resolved covers stay idle.
export function pendingSearchCoverRows(rows,requested){
 const next=[];
 for(const book of rows){
  const url=editionSearchCover(book)||isbnCover(book);
  if(!url||directOpenLibrary(book.cover)||book.catalogCoverApproved||requested.has(url))continue;
  requested.add(url);next.push(book);
 }
 return next;
}
function idCover(id){return COVER_ORIGIN+"/b/id/"+id+"-L.jpg?default=false";}
export function openLibraryCover(url){return !!parseOpenLibraryImage(url);}
// Restoring an already retained personal reference is not a new edition
// search. Preserve its image identity, request only the largest delivery
// size and missing-image status, and never modify the saved reference.
// Do not adopt old metadata URLs, work IDs, arbitrary query strings, or a
// legacy ISBN that differs from the book's validated ISBN.
export function retainedOpenLibraryDisplay(book,retained){
 if(!book?.id||book.sourceId||book.catalogCoverApproved||!retained||retained.sourceId||
  retained.catalogCoverApproved||retained.id!==book.id||retained.cover!==book.cover||
  ["title","author","format","isbn","noISBN"].some(k=>retained[k]!==book[k]))return "";
 const ref=parseOpenLibraryImage(book.cover);
 if(!ref)return "";
 // A retained numeric image ID or edition OLID identifies the original
 // image directly; its identity doesn't require inventing a book ISBN.
 // ISBN delivery still must match the book's independently validated ISBN.
 if(ref.kind==="isbn")return coverISBN(book)&&coverISBN({isbn:ref.id})===coverISBN(book)?isbnCover(book):"";
 return COVER_ORIGIN+"/b/"+ref.kind+"/"+ref.id+"-L.jpg?default=false";
}
// Check current personal membership every time; never grant a retained
// image route to a stale or deleted record.
export function personalBook(books,id){
 return Array.isArray(books)&&id?books.find(row=>row?.id===id)||null:null;
}
export function displayCoverReference(book,data){
  // Only consult already loaded personal rows. Search results, unsaved
  // draft photos, and shared books cannot gain a legacy display route.
  if(!book?.cover||coverKey(book.cover)!=="openArt"||directOpenLibrary(book.cover))return book?.cover;
  const retained=personalBook(data?.books,book.id);
  return retainedOpenLibraryDisplay(book,retained)||book.cover;
}
export function coverAttribution(book){
  if(!openLibraryCover(book?.cover))return "";
  const isbn=coverISBN(book);
  const ref=parseOpenLibraryImage(book.cover);
  return ref?.kind==="olid"?EDITION_ORIGIN+"/books/"+ref.id:isbn?EDITION_ORIGIN+"/isbn/"+isbn:EDITION_ORIGIN;
}
// Only edition-level records with the exact normalized ISBN are trusted.
// A work-level cover, missing ISBN or a different edition is never substituted.
export function editionCoverIDs(record,isbn){
  if(!/^\/books\/OL\d+M$/.test(record?.key||""))return [];
  const ids=[...(Array.isArray(record.isbn_13)?record.isbn_13:[]),
    ...(Array.isArray(record.isbn_10)?record.isbn_10:[])];
  if(!ids.some(v=>coverISBN({isbn:v})===isbn))return [];
  return [...new Set((Array.isArray(record.covers)?record.covers:[])
    .filter(v=>Number.isSafeInteger(v)&&v>0))].slice(0,MAX_CHOICES);
}
export function qualityCover(width,height){
  // Reject missing 1x1 and small/thumbnail artwork. L is the largest
  // documented delivery size; never upscale/recompress a returned image.
  return Number.isInteger(width)&&Number.isInteger(height)&&
    Math.min(width,height)>=240&&Math.max(width,height)>=400&&
    width*height<=48_000_000;
}
export function canSuggestCover(book,flags){
  if(!coverISBN(book)||!flags?.openLibraryCoverDisplay||book?.catalogCoverApproved)return false;
  if(!book.cover||openLibraryCover(book.cover))return true;
  const key=coverKey(book.cover);
  return !!key&&!flags[key]&&/^https:\/\//.test(book.cover);
}
export function applyOpenLibraryCover(current,original,url){
  if(!url||!directOpenLibrary(url)||!coverISBN(original)||
    coverISBN(current)!==coverISBN(original)||current.id!==original.id||
    current.cover!==original.cover||current.title!==original.title||
    current.author!==original.author||current.format!==original.format)return current;
  const next={...current,cover:url,coverZoom:1,coverX:50,coverY:50};
  delete next.catalogCoverFrame;
  delete next.catalogCoverApproved;
  if(next.cover!==current.cover)delete next.openLibraryCoverApprovedUrl;
  return next;
}
function waitFor(task,signal,ms){
  if(signal?.aborted||ms<=0)return Promise.resolve(null);
  return new Promise(resolve=>{
    let done=false;
    const finish=value=>{if(done)return;done=true;clearTimeout(timer);
      signal?.removeEventListener("abort",cancel);resolve(value);};
    const cancel=()=>finish(null);
    const timer=setTimeout(cancel,ms);
    signal?.addEventListener("abort",cancel,{once:true});
    task.then(finish,cancel);
  });
}
export function createCoverService({readPolicy,probe,fetchEdition,clock=Date.now}){
  const cache=new Map(),pending=new Map(),editionCache=new Map(),editionPending=new Map();
  let starts=[],active=0,editionStart=-Infinity,blockedUntil=0;
  function backoff(error){
    const raw=error?.status??error?.statusCode??String(error?.message??error).match(/(?:HTTP|status(?: code)?)\s*[:=]?\s*(403|429)\b/i)?.[1];
    if(Number(raw)!==403&&Number(raw)!==429)return;
    const hint=String(error?.retryAfter||"").trim();
    const delay=/^\d+$/.test(hint)?Number(hint)*1000:Date.parse(hint)-clock();
    blockedUntil=Math.max(blockedUntil,clock()+Math.max(WINDOW,Number.isFinite(delay)?Math.min(delay,86400000):0));
  }
  const current=(map,key)=>{const v=map.get(key);return v&&v.expires>clock()?v:null;};
  function retain(map,key,value,ttl){
    map.delete(key);map.set(key,{value,expires:clock()+ttl});
    while(map.size>200)map.delete(map.keys().next().value);
  }
  async function enabled(signal,deadline){
    if(signal?.aborted||clock()>=deadline||clock()<blockedUntil)return false;
    const value=await waitFor(Promise.resolve().then(readPolicy),signal,deadline-clock());
    return !!value?.openLibraryCoverDisplay&&!signal?.aborted&&clock()<deadline&&clock()>=blockedUntil;
  }
  function request(url){
    if(clock()<blockedUntil)return Promise.resolve(null);
    const hit=current(cache,url);
    if(hit)return Promise.resolve(hit.value);
    if(pending.has(url))return pending.get(url);
    starts=starts.filter(t=>t>clock()-WINDOW);
    if(active>=MAX_ACTIVE||starts.length>=MAX_REQUESTS)return Promise.resolve(null);
    starts.push(clock());active++;
    // Native Image.getSize cannot cancel a transport. Keep the slot until it
    // actually settles, and bound each caller independently. No runaway retries.
    const task=Promise.resolve().then(()=>probe(url)).then(size=>{
      const result=qualityCover(size?.width,size?.height)?{url,...size}:null;
      retain(cache,url,result,result?POSITIVE_TTL:NEGATIVE_TTL);
      return result;
    }).catch(error=>{backoff(error);retain(cache,url,null,NEGATIVE_TTL);return null;})
      .finally(()=>{active--;pending.delete(url);});
    pending.set(url,task);return task;
  }
  // A recently cancelled page may still have native image probes in flight.
  // Wait for an existing slot within the caller's deadline instead of
  // incorrectly treating every new result as a missing cover.
  async function requestWithin(url,signal,ms){
    const deadline=clock()+ms;
    while(active>=MAX_ACTIVE&&!pending.has(url)&&!current(cache,url)){
      if(signal?.aborted||clock()>=deadline||clock()<blockedUntil)return null;
      const settled=await waitFor(Promise.race([...pending.values()].map(job=>job.then(()=>true))),signal,deadline-clock());
      if(!settled)return null;
    }
    if(signal?.aborted||clock()>=deadline)return null;
    return waitFor(request(url),signal,deadline-clock());
  }
  async function findDefault(book,signal,ms=3200){
    const url=isbnCover(book),deadline=clock()+ms;
    if(!url||!await enabled(signal,deadline))return null;
    const result=await requestWithin(url,signal,deadline-clock()-Math.min(150,ms/10));
    return result&&await enabled(signal,deadline)?result:null;
  }
  // Search thumbnails are resolved separately from saved-book edits. Prefer
  // the exact provider edition (also works for editions without ISBNs).
  // Fall back to its own ISBN, never to another edition or a work cover.
  async function findSearchDefault(book,signal,ms=3200){
    const url=editionSearchCover(book),deadline=clock()+ms;
    if(!url)return findDefault(book,signal,ms);
    if(!await enabled(signal,deadline))return null;
    const result=await requestWithin(url,signal,deadline-clock()-Math.min(150,ms/10));
    if(result&&await enabled(signal,deadline))return result;
    if(!signal?.aborted&&coverISBN(book)&&deadline-clock()>150)
      return findDefault(book,signal,deadline-clock());
    return null;
  }
  async function exactIDs(isbn,signal,ms){
    if(clock()<blockedUntil)return [];
    const hit=current(editionCache,isbn);
    if(hit)return hit.value;
    if(!editionPending.has(isbn)){
      if(clock()-editionStart<1000)return [];
      editionStart=clock();
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),3000);
      const task=Promise.resolve().then(()=>fetchEdition(isbn,ctl.signal))
        .then(record=>{const ids=editionCoverIDs(record,isbn);
          retain(editionCache,isbn,ids,ids.length?POSITIVE_TTL:NEGATIVE_TTL);return ids;})
        .catch(error=>{backoff(error);retain(editionCache,isbn,[],NEGATIVE_TTL);return [];}).finally(()=>{clearTimeout(timer);editionPending.delete(isbn);});
      editionPending.set(isbn,task);
    }
    return await waitFor(editionPending.get(isbn),signal,ms)||[];
  }
  async function findChoices(book,signal,ms=6000){
    const isbn=coverISBN(book),deadline=clock()+ms;
    if(!isbn||!await enabled(signal,deadline))return [];
    const ids=await exactIDs(isbn,signal,Math.min(3000,deadline-clock()));
    if(!await enabled(signal,deadline))return [];
    // Cover IDs avoid duplicate ISBN requests and represent actual individual images.
    // If no verified edition IDs, try the direct exact-ISBN cover only.
    const urls=ids.length?ids.map(idCover):[isbnCover(book)];
    const workDeadline=deadline-Math.min(150,ms/10);
    const selected=[];
    let cursor=0;
    async function worker(){
      while(cursor<urls.length&&!signal?.aborted&&clock()<workDeadline){
        const url=urls[cursor++];
        const result=await requestWithin(url,signal,workDeadline-clock());
        if(result)selected.push(result);
      }
    }
    await Promise.all(Array.from({length:Math.min(MAX_ACTIVE,urls.length)},worker));
    if(!selected.length&&ids.length&&clock()<workDeadline){
      const backup=await requestWithin(isbnCover(book),signal,workDeadline-clock());
      if(backup)selected.push(backup);
    }
    if(!await enabled(signal,deadline))return [];
    return selected.sort((a,b)=>b.width*b.height-a.width*a.height||a.url.localeCompare(b.url));
  }
  async function enrich(rows,signal,ms=12000,onHit=()=>{}){
    const deadline=clock()+ms;
    const flags=await waitFor(Promise.resolve().then(readPolicy),signal,deadline-clock());
    if(!flags?.openLibraryCoverDisplay||signal?.aborted)return rows;
    const next=rows.slice();let cursor=0;
    async function worker(){
      while(cursor<rows.length&&!signal?.aborted&&clock()<deadline){
        const i=cursor++,b=rows[i];
        // Keep already resolved references and personal/approved art. A
        // search edition with a validated OLID can be resolved without ISBN.
        if(directOpenLibrary(b.cover)||b.catalogCoverApproved)continue;
        const editionURL=editionSearchCover(b);
        if(!canSuggestCover(b,flags)&&!(editionURL&&(!b.cover||openLibraryCover(b.cover))))continue;
        const result=await findSearchDefault(b,signal,Math.min(3200,deadline-clock()));
        if(result&&!signal?.aborted){
          const updated=result.url===editionURL
            ?{...b,cover:result.url,coverZoom:1,coverX:50,coverY:50}
            :applyOpenLibraryCover(b,b,result.url);
          if(updated!==b){next[i]=updated;onHit(i,updated);}
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(MAX_ACTIVE,rows.length)},worker));
    return signal?.aborted?rows:next;
  }
  return {findDefault,findChoices,enrich};
}

