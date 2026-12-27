import {policy} from "./providerPolicy";

import {firebaseFetch} from "../port/firebaseTransport";
import {pageReads} from "../port/readCache";
import {verifiedEditions} from "./editionCache";
import { validISBN, normISBN, cleanISBN } from "../port/core";
import {
  imageChoices, catalogImageChoices, mergeSearchBooks, searchRank, sortSearchRows, crossrefEdition, supplementalBookSearch,
  ttcCatalogFields, catalogFieldPresent, catalogCoverFromProvider, cleanSearchText,
  googleBook,
  openLibraryBook,
  searchTerms, withoutTitleArticle, autoRanker,
  searchIdentifier,
  fetchIdentifierEditions,
  fetchJSON, finnaPaused,
} from "./catalog";
import {searchEditionRows} from "./ranking";
import {finnaText,crossrefText,dataciteText,audioSiloText} from "./openTextSearch";

// Cache identity only; leave the original provider query and punctuation intact.
export const searchCacheIdentity=value=>typeof value==="string"?value.trim().replace(/\s+/g," ").normalize("NFC").toLowerCase():value;
export function bookSeed(book, catalog = false) {
  const seed = {};
  for (const field of ttcCatalogFields)
    if (catalogFieldPresent(book[field])) seed[field] = book[field];
  if (catalog) {
    if (seed.cover && !catalogCoverFromProvider(seed.cover)) {
      delete seed.cover;
    }
    if (validISBN(cleanISBN(seed.isbn || "")))
      seed.matchingLinks = [{source:"catalog",id:normISBN(seed.isbn)}];
  }
  return seed;
}

export function rankedMatches(books, text, mode, by, isbn) {
  const query = cleanSearchText(text), author = cleanSearchText(by);
  if (!query) return [];
  const id=!isbn&&searchIdentifier(text.trim(),mode);
  const parts=searchTerms(text,mode,by);
  const rank=!isbn&&!id&&mode==="auto"?autoRanker(parts.title?parts.title+" "+parts.author:text):null;
  const matches = [];
  for (const book of books) {
    if (!book.title) continue;
    if(id?.field==="amazon"||rank){
      const score=rank?rank(book):String(book.asin||"").trim().toUpperCase()===id.value?0:4;
      if(score<4)matches.push({book,score});
      continue;
    }
    const title = cleanSearchText(book.title), writer = cleanSearchText(book.author);
    const partial = mode === "author" ? writer.includes(query)
      : mode === "title-author" ? title.includes(query) && writer.includes(author)
      : title.includes(query) || writer === query;
    const score = isbn ? (normISBN(book.isbn || "") === isbn ? 0 : 99)
      : mode === "title-author" && title === query && writer === author ? 1
      : title === query ? 2 : partial && query.length >= 3 ? 3 : 99;
    if (score < 99) matches.push({book,score});
  }
  return matches.sort((a,b) => a.score-b.score || a.book.title.localeCompare(b.book.title))
    .slice(0,8);
}

// A source may stall during authentication, transport or JSON decoding.
export async function bounded(task, parent, ms) {
  const controller = new AbortController();
  let timer, cancel;
  const timeout = new Promise((_, reject) => {
    cancel = () => {
      controller.abort();
      reject(Error("Lookup interrupted."));
    };
    timer = setTimeout(cancel, ms);
    parent?.addEventListener("abort", cancel);
  });
  try {
    if (parent?.aborted) cancel();
    return await Promise.race([timeout, Promise.resolve().then(() => {
      if (controller.signal.aborted) throw Error("Cancelled");
      return task(controller.signal);
    })]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}

async function catalogRead(account,data,signal,fresh=false){
  const active=await policy();
  const modern=Number.isSafeInteger(active.routerRevision);
  const scope=data.openISBN?["finna","wikidata","poland","dnb",...(modern?["isbnio","datacite","crossref"]:[])].filter(k=>active[k]):[];
  if(data.externalText===1?false:data.openISBN?!scope.length:!active.catalog)return [];
  return pageReads.read(account,"catalog",[data.isbn,searchCacheIdentity(data.title),searchCacheIdentity(data.author),data.candidatePage||0,data.externalText||0,data.offset||0,data.queryMode||"",searchCacheIdentity(data.query||""),data.cursor||null,active.google,active.open,active.googleArt,active.openArt,active.routerRevision,...(data.editionWork?[data.editionWork]:[]),...scope],async child=>{
    const token=await account.getIdToken();
    if(child.aborted)throw Error("Cancelled");
    const response=await firebaseFetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcCatalogLookup",{
      signal:child,method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({data:{...data,freeVersion:2,...(modern&&data.openISBN?{router:1}:{})}}),
    });
    if(!response.ok)throw Error("Catalog unavailable.");
    const {result}=await response.json();
    if(!Array.isArray(result?.books))throw Error("Invalid catalog response.");
    if(data.openISBN){
      if(result.incomplete)throw Error("Some open sources unavailable.");
      return result.books.filter(b=>b?.isbn===data.isbn&&scope.includes(b.source)&&typeof b.title==="string"&&b.title.trim())
       .map(b=>({isbn:data.isbn,title:b.title,...(typeof b.author==="string"?{author:b.author}:{}),referenceSource:b.source==="isbnio"&&/^[a-z0-9]{2,20}$/.test(b.origin)?"ISBN.io · "+b.origin:b.source}));
    }
    // Older catalog servers can return approved community uploads. Hide the pixels
    // at the network boundary only. Never mutate personal library photos.
    const rows=result.books.map(book=>{
      if(!book?.catalogCoverApproved&&!String(book?.cover||"").startsWith("data:"))return book;
      const {cover,catalogCoverApproved,...metadata}=book;return metadata;
    });
    if(data.externalText===1)return result.externalText===1?{rows,enabled:result.enabled===true,nextOffset:result.nextOffset}: {rows:[],enabled:false,nextOffset:null};
    if(data.candidatePage===1)return {rows,nextCursor:result.nextCursor||null,modern:Object.hasOwn(result,"nextCursor")};
    return rows;
  },{signal,ttl:300000,fresh});
}
export async function findBooks(account,text,mode,author,offset=0) {
  const page = await lookupPage(account,text,mode,author,{offset});
  if (!page.rows.length && page.failed.length)
    throw Error("Search could not be completed. Try again or use Manual Entry.");
  return page.rows;
}

export async function lookupPage(
  account,
  text,
  mode = "auto",
  author = "",
  {offset=0, previous, evidence, recoverEdition=false, review=false, skipCatalog=false, expand=false, visible=0, retry=false, signal, timeout=12000, onProgress, visibleLimit=10} = {},
) {
  let q = text.trim();
  const
    numericISBN = ["isbn","auto","asin"].includes(mode) &&
      /^[0-9Xx -]+$/.test(q) && validISBN(cleanISBN(q)),
    key = numericISBN ? null : searchIdentifier(q, mode);
  if (!q || (mode === "title-author" && !author.trim()))
    throw Error("Enter the search details.");
  if (key?.invalidLink || (mode === "asin" && !key && !numericISBN))
    throw Error("Check the ASIN or book link.");

  const isbn = numericISBN ? normISBN(q) : "";
  // Declining an exact edition does not mean excluding TTC's other title
  // or author matches. The expanded text result set must retain its catalog.
  skipCatalog=skipCatalog&&!!(isbn||key);
  if (mode === "isbn" && !isbn) throw Error("Check the ISBN before searching.");
  const parts = searchTerms(q, mode, author.trim());
  let autoRank;
  if(mode==="auto"&&!isbn&&!key){
    if(parts.title&&parts.author){
      q=parts.title;author=parts.author;mode="title-author";
      autoRank=autoRanker(q+" "+author);
    }else{
      q=q.replace(/[^\p{L}\p{N}’']+/gu," ").trim();
      if(!q)throw Error("Enter a title or author.");
      autoRank=autoRanker(q);
    }
  }
  const relaxedTitle=parts.title?withoutTitleArticle(parts.title):"";
  const relaxedQuery=mode==="auto"&&!parts.author?withoutTitleArticle(q):mode==="title"?withoutTitleArticle(q):q;
  const hasArticle=!isbn&&!key&&mode!=="author"&&(relaxedTitle!==parts.title||relaxedQuery!==q);
  const providerParts=hasArticle?{...parts,title:relaxedTitle}:parts;
  const providerQuery=hasArticle?relaxedQuery:q;
  async function catalog(signal) {
    const data={isbn,title:isbn?"":parts.title||(!parts.author?q:""),author:isbn?"":parts.author||""};
    let found=await catalogRead(account,data,signal,retry);
    // An unqualified Auto search can be a person's name. Try the author
    // index only when the initial title lookup did not find anything.
    if(!found.length&&!review&&!isbn&&mode==="auto"&&!parts.title&&!parts.author)
      found=await catalogRead(account,{isbn:"",title:"",author:q},signal,retry);
    return found.filter(b=>b?.title).map(b=>({...bookSeed(b,true),referenceSource:"TTC Catalog"}));
  }
  async function catalogText(child,start){
    const queryMode=mode==="auto"&&parts.author&&parts.title?"title-author":mode==="author"?"author":mode==="title-author"?"title-author":mode==="title"?"title":"auto";
    const articlePage=hasArticle&&start?.articleFallback===1;
    const requestData=(relaxed,cursor)=>{
      const p=relaxed?providerParts:parts,query=relaxed?providerQuery:q;
      return {isbn:"",title:p.title||(!p.author?query:""),author:p.author||"",candidatePage:1,queryMode,query,
        ...(cursor&&typeof cursor==="object"?{cursor:{phase:cursor.phase,last:cursor.last}}:{})};
    };
    let data=requestData(articlePage,start),found=await catalogRead(account,data,child,retry),fallback=articlePage;
    if(!found.modern&&!found.rows?.length&&queryMode==="auto")
      found=await catalogRead(account,{...data,title:"",author:q},child,retry);
    // Preserve exact original-title matches and only perform one relaxed
    // lookup when the original initial catalog page is genuinely empty.
    // Cache identity matches a direct search for the stripped title.
    if(hasArticle&&!articlePage&&!start&&!found.rows?.length&&!found.nextCursor){
      fallback=true;found=await catalogRead(account,requestData(true,null),child,retry);
    }
    const rows=(found.rows||[]).filter(b=>b?.title).map(b=>{
      if(b.catalogStatus==="unverified")return {...bookSeed({...b,cover:""}),catalogStatus:"unverified",referenceSource:"TTC Catalog · Unverified"};
      return {...bookSeed(b,true),catalogStatus:"verified",referenceSource:"TTC Catalog"};
    });
    return {rows,count:rows.length,nextCursor:found.nextCursor&&fallback?{...found.nextCursor,articleFallback:1}:found.nextCursor};
  }
  async function openLibraryText(child,start){
    const queryMode=mode==="auto"&&parts.author&&parts.title?"title-author":mode==="author"?"author":mode==="title-author"?"title-author":mode==="title"?"title":"auto";
    const found=await catalogRead(account,{isbn:"",externalText:1,queryMode,query:providerQuery,title:providerParts.title,author:parts.author,offset:start||0},child,retry);
    const rows=(found.rows||[]).filter(b=>b?.catalogStatus==="external"&&b.title).map(b=>({...bookSeed({...b,cover:""}),catalogStatus:"external",referenceSource:"Open Library",referenceURL:b.referenceURL,workKey:b.workKey,editionKey:b.editionKey}));
    return {rows,count:rows.length,nextOffset:found.nextOffset};
  }
  const flags=await policy();
  if(signal?.aborted)throw Error("Search cancelled.");
  const catalogOnly=flags.catalog&&!flags.open&&!flags.google;
  const onlineTextAllowed=!!account?.getIdToken&&!flags.open&&Number.isSafeInteger(flags.routerRevision);
  const enabled=name=>name==="finnaText"&&finnaPaused()?false:name==="openLibraryText"?onlineTextAllowed:(name!=="crossref"||!Number.isSafeInteger(flags.routerRevision))&&!!flags[({catalog:"catalog",catalogText:"catalog",editions:"open",open:"open",openAlt:"open",google:"google",googleAlt:"google",feed:"google",crossref:"crossref",finnaText:"finna",crossrefText:"crossref",dataciteText:"datacite",audioSiloText:"audioSilo"})[name]];
  let catalogUnavailable=false;
  if (review && !skipCatalog && flags.catalog && !key && account?.getIdToken) {
    if(signal?.aborted)throw Error("Search cancelled.");
    const startUID=account.uid;
    const cacheKey=isbn?isbn+":"+[flags.google,flags.open,flags.googleArt,flags.openArt].join(":"):"";
    const cached=verifiedEditions.get(account,cacheKey);
    if(cached)return {candidates:[cached]};
    let matches = [];
    try {
      matches = (await bounded(catalog,signal,Math.min(timeout,7000)))
        .filter(b => validISBN(cleanISBN(b.isbn || "")) && (!isbn || normISBN(b.isbn) === isbn))
        .slice(0,8);
    } catch {
      catalogUnavailable=true;
      if (signal?.aborted) throw Error("Search cancelled.");
    }
    if(signal?.aborted||startUID!==account.uid)throw Error("Search cancelled.");
    if(matches.length){
      if(isbn)verifiedEditions.put(account,cacheKey,matches[0]);
      return {candidates:matches};
    }
  }
  const words = mode === "title-author" ? providerParts.title + " " + parts.author : providerQuery;
  const terms = {q, mode, isbn, ...parts,autoRank};
  const providerTerms = {q:providerQuery,mode,isbn,...providerParts};
  async function open(child, start, alternate = false) {
    if (isbn && !alternate) {
      const code = "ISBN:" + isbn;
      const found = await fetchJSON(
        "https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys=" + code, child);
      const item = found[code];
      if (!item) return [];
      const ids = [...(item.identifiers?.isbn_13 || []), ...(item.identifiers?.isbn_10 || [])]
        .filter(id => validISBN(cleanISBN(id)));
      if (ids.length && !ids.some(id => normISBN(id) === isbn)) return [];
      return [openLibraryBook(item, isbn)];
    }
    const query = isbn ? {isbn} : alternate
      ? {[parts.title || parts.author ? "q" : "title"]:words}
      : providerParts.title || providerParts.author ? providerParts : {q:providerQuery};
    const fields = "key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,language,publisher,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publish_date,editions.publisher,editions.language";
    const params = Object.entries(query).filter(([,v]) => v)
      .map(([k,v]) => k + "=" + encodeURIComponent(v)).join("&");
    const found = await fetchJSON("https://openlibrary.org/search.json?" +
      params + "&fields=" + fields + "&limit=20&offset=" + start, child);
    const docs = found.docs || [];
    return {rows:docs.flatMap(work => searchEditionRows(work)), count:docs.length,
      total:found.numFound ?? found.num_found};
  }
  async function google(child, start, alternate = false) {
    const phrase = text => '"' + text.replace(/["\\]/g, " ").trim() + '"';
    const fields = [providerParts.title && "intitle:" + phrase(providerParts.title),
      parts.author && "inauthor:" + phrase(parts.author)].filter(Boolean);
    const term = alternate ? isbn || (fields.length ? words : "intitle:" + phrase(q))
      : isbn ? "isbn:" + isbn : fields.join(" ") || words;
    const found = await fetchJSON(
      "https://www.googleapis.com/books/v1/volumes?q=" + encodeURIComponent(term) +
      "&showPreorders=true&startIndex=" + start + "&maxResults=20", child);
    const items = found.items || [];
    return {rows:items.map(googleBook), count:items.length, total:found.totalItems};
  }
  const providers = key ? {
    editions: (child, start) => fetchIdentifierEditions(key, start, url => fetchJSON(url, child))
  } : { ...(account?.getIdToken && !isbn && expand && !skipCatalog ? {catalogText} : {}),
    ...(account?.getIdToken && !offset && (!expand||catalogOnly) && !review && !skipCatalog && (isbn||!expand) ? {catalog} : {}), open, google };
  // Author/title searches use the already authorized open metadata providers
  // as real in-app results, not an external web-search link. These
  // requests only run after the explicit search flow's TTC Catalog step.
  if (!isbn && !key && expand) {
    if(onlineTextAllowed)providers.openLibraryText=openLibraryText;
    for(const [name,fn] of [["finnaText",finnaText],["crossrefText",crossrefText],["dataciteText",dataciteText],["audioSiloText",audioSiloText]]){
      providers[name]=(child,start)=>{
        const request=signal=>fn(providerTerms,start,url=>fetchJSON(url,signal));
        return account?.uid?pageReads.read(account,"publicTextMetadata",[name,mode,searchCacheIdentity(providerQuery),searchCacheIdentity(author),start],request,{signal:child,ttl:300000,fresh:retry}):request(child);
      };
    }
  }
  const cursors = {...(previous?.cursors || Object.fromEntries(
    Object.keys(providers).map(name => [name, offset])
  ))};
  Object.assign(providers, {
    openAlt: (child,start) => open(child,start,true),
    googleAlt: (child,start) => google(child,start,true),
    feed: (child,start) => supplementalBookSearch(terms,start,url => fetchJSON(url,child)),
    crossref: child => crossrefEdition(isbn,url => fetchJSON(url,child)),
  });
  const failed = retry ? [] : [...(previous?.failed || [])];
  const rows = (previous?.rows || []).map(b => {
    const copy = {...b};
    catalogImageChoices.set(copy,imageChoices(b));
    return copy;
  });
  let locked=visible,publishedCount=visible;
  const progressive=typeof onProgress==="function";
  const visibleNow=()=>Math.max(0,Number(typeof visibleLimit==="function"?visibleLimit():visibleLimit)||0);
  function lockBrowsed(){if(progressive&&!autoRank)locked=Math.max(locked,Math.min(publishedCount,visibleNow()));}
  function sortUnseen(){
    if(isbn||key)return;
    lockBrowsed();
    const rest=rows.splice(locked);
    rows.push(...sortSearchRows(rest,terms));
  }
  function publish(){
    if(!progressive||signal?.aborted||!rows.length)return;
    // Auto ranks the current page as results arrive. Prior pages stay fixed.
    sortUnseen();
    // Do not crowd the first screen with unrelated fallback hits just
    // because that database answered first. Keep them for the final list.
    const relevantEnd=isbn||key?rows.length:locked+rows.slice(locked).filter(b=>searchRank(b,terms)<4).length;
    if(!relevantEnd)return;
    if(!autoRank)locked=Math.max(locked,Math.min(relevantEnd,visibleNow()));
    publishedCount=relevantEnd;
    const snapshot=rows.slice(0,relevantEnd).map(b=>{
      const copy={...b};
      catalogImageChoices.set(copy,imageChoices(b));
      return copy;
    });
    onProgress({rows:snapshot,cursors:{...cursors},failed:[...failed],
      more:Object.keys(cursors).some(name=>!failed.includes(name))});
  }
  function accept(name,response){
      if(signal?.aborted)return;

      if (response.status === "rejected") {
        failed.push(name);
        return;
      }
      const value = response.value;
      const count = value.count ?? value.length;
      const incoming = value.rows ?? value;
      if(evidence){
        const reviewSource=({catalog:"TTC Catalog",catalogText:"TTC Catalog",openLibraryText:"Open Library",google:"Google Books",open:"Open Library",openAlt:"Open Library",googleAlt:"Google Books",finnaText:"Finna",crossrefText:"Crossref",dataciteText:"DataCite",audioSiloText:"AudioSilo Meta"})[name];
        if(reviewSource)for(const row of incoming)evidence.push({...row,reviewSource});
      }
      mergeSearchBooks(rows, isbn ? incoming.filter(b => normISBN(b.isbn || "") === isbn) : incoming);
      if(name==="openLibraryText"){
        if(Number.isInteger(value.nextOffset)&&value.nextOffset>0)cursors[name]=value.nextOffset;else delete cursors[name];
        return;
      }
      if(name==="catalogText"){
        if(value.nextCursor)cursors[name]=value.nextCursor;else delete cursors[name];
        return;
      }
      // An Open Library work may contain several editions. Advance by works.
      cursors[name] += count;
      if (isbn || name === "catalog" || !count ||
          (Number.isFinite(value.total) ? cursors[name] >= value.total : count < 20))
        delete cursors[name];
  }
  async function batch(names) {
    for(const name of names)if(!enabled(name))delete cursors[name];
    names=names.filter(enabled);
    // Keep TTC at the front of the request order. Opt-in consumers can
    // receive each settled result independently; other consumers retain
    // the deterministic provider priority and final-only contract.
    const requests=names.map(name=>bounded(child=>providers[name](child,cursors[name]),signal,timeout));
    if(progressive){
      await Promise.all(requests.map((request,i)=>request.then(
        value=>({status:"fulfilled",value}),
        reason=>({status:"rejected",reason})
      ).then(response=>{
        if(signal?.aborted)return;
        accept(names[i],response);
        if(response.status==="fulfilled"&&(response.value.rows??response.value).length)publish();
      })));
    }else{
      const responses=await Promise.allSettled(requests);
      if(!signal?.aborted)responses.forEach((response,i)=>accept(names[i],response));
    }
    if(signal?.aborted)throw Error("Search cancelled.");
  }
  await batch(Object.keys(cursors).filter(name =>
    retry ? previous?.failed.includes(name) : !previous?.failed.includes(name)
  ));
  if (recoverEdition && isbn && !rows.length && failed.includes("open")) {
    cursors.openAlt = 0;
    await batch(["openAlt"]);
  }
  if (expand && !key && !previous && !offset &&
      !rows.some(b => isbn ? !!b.author : searchRank(b,terms) === 0)) {
    const extra = ["feed"];
    if (isbn || !failed.includes("open")) extra.push("openAlt");
    if (!failed.includes("google")) extra.push("googleAlt");
    if (isbn&&!Number.isSafeInteger(flags.routerRevision)) extra.push("crossref");
    for (const name of extra) cursors[name] = 0;
    await batch(extra);
  }
  sortUnseen();
  // v1.24.3 alternate-title exception, original/app.js lines 2774–2786.
  const paperback = "9798329347371";
  if ((flags.open||flags.google) && expand && !previous && !key && !offset &&
      (isbn === paperback || (!isbn && mode !== "author" && mode !== "asin" &&
        /^dead med(?: freida mcfadden)?$/.test(cleanSearchText(q)))) &&
      !rows.some(b => cleanSearchText(b.title) === "dead med")) {
    const matches = isbn ? [] : (await lookupPage(null, paperback, "isbn", "", {signal,timeout})).rows;
    if (!matches.length) matches.push({
      title:"Dead Med",author:"Freida McFadden",isbn:paperback,format:"Physical",
      referenceSource:"Jackson Public Library catalog",referenceURL:"https://jacksonlibrary.org/Record/151629"
    });
    // Preserve partial results already visible if a fallback contributes.
    if(progressive&&locked)mergeSearchBooks(rows,matches);
    else{mergeSearchBooks(matches,rows);rows.splice(0,rows.length,...matches);}
  }
  if(catalogUnavailable&&!expand)failed.push("catalog");
  const supplemental=isbn&&account?.getIdToken&&(flags.isbnio||flags.datacite||(Number.isSafeInteger(flags.routerRevision)&&flags.crossref)||flags.finna||flags.poland||flags.dnb||flags.wikidata);
  if(supplemental&&!rows.length&&!offset&&(!previous||retry)){
    try{
      // The modern server has a hard 8s search budget. Allow 2s for the
      // callable transport/auth overhead, but never extend a shorter caller
      // deadline or the previous installed server's original allowance.
      const serverAllowance=Number.isSafeInteger(flags.routerRevision)?10000:8000;
      const extra=await bounded(child=>catalogRead(account,{isbn,openISBN:true},child,retry),signal,Math.min(timeout,serverAllowance));
      if(signal?.aborted)throw Error("Search cancelled.");
      mergeSearchBooks(rows,extra);
      if(extra.length)publish();
      if(evidence)for(const b of extra)evidence.push({...b,reviewSource:b.referenceSource});
    }catch{
      if(signal?.aborted)throw Error("Search cancelled.");
      failed.push("openISBN");
    }
  }
  const paused=!flags.catalog&&!flags.open&&!flags.google&&!(isbn&&flags.crossref&&!Number.isSafeInteger(flags.routerRevision))&&!supplemental&&!(expand&&!isbn&&!key&&((flags.finna&&!finnaPaused())||flags.crossref||flags.datacite||flags.audioSilo));
  return {rows, cursors, failed, ...(paused?{paused:true}:{}),
    more:Object.keys(cursors).some(name => !failed.includes(name))};
}

export async function matchCatalog(account, query, parent) {
  const q = query.trim();
  const isbn = validISBN(cleanISBN(q)) ? normISBN(q) : "";
  if (!isbn && q.length < 3) throw Error("Enter at least three characters.");
  const terms=searchTerms(q,"auto","");
  return bounded(async signal=>{
  const data={isbn,title:isbn?"":terms.title||(!terms.author?q:""),author:isbn?"":terms.author||""};
  return (await catalogRead(account,data,signal))
    .filter(
      (x) =>
        x.title &&
        validISBN(cleanISBN(x.isbn || "")) &&
        (!isbn || normISBN(x.isbn) === isbn),
    )
    .slice(0, 8)
    .map((b) => ({ ...bookSeed(b,true), sourceId: "catalog" }));
  },parent,7000);
}

// Fill gaps only from an exact ISBN. A confirmed TTC entry needs no extra lookup.
export async function completeEdition(seed, signal) {
  const isbn = cleanISBN(seed.isbn || "");
  if (!validISBN(isbn) || seed.matchingLinks?.some(link => link.source === "catalog") ||
      ttcCatalogFields.every(k => catalogFieldPresent(seed[k]))) return seed;
  if(!(await policy()).enrich)return seed;
  const result = {...seed};
  try {
    const page = await lookupPage(null, normISBN(isbn), "isbn", "", {
      signal, timeout:3500, recoverEdition:true,
    });
    for (const match of page.rows) {
      if (normISBN(match.isbn || "") !== normISBN(isbn)) continue;
      for (const key of ttcCatalogFields) {
        if (catalogFieldPresent(result[key]) || !catalogFieldPresent(match[key])) continue;
        if (key === "cover" && !catalogCoverFromProvider(match[key])) continue;
        result[key] = match[key];
      }
    }
  } catch (error) {
    if (signal.aborted) throw error;
    // An offline provider must not prevent editing an already confirmed book.
  }
  return result;
}

export async function shoppingEdition(account,code,signal) {
  const page=await lookupPage(account,code,"isbn","",{signal,review:true});
  const hit=(page.candidates||page.rows).find(b=>normISBN(b.isbn||"")===normISBN(code)&&typeof b.title==="string"&&b.title.trim());
  if(!hit&&(page.paused||page.failed?.length))throw Error("Edition lookup unavailable.");
  return hit||null;
}




// Explicit action only. Preserve the outer search cursor and source ordering.
// Load one work page per tap, and reuse the existing title/author cache.
export async function discoverEditions(account,group,previous,signal,editionGroups){
  const seed=group.books[0],title=seed.title.trim(),author=seed.author.trim();
  if(!account?.getIdToken||!title||!author||signal.aborted)throw Error("Search unavailable");

  const same=rows=>editionGroups(rows).find(g=>g.key===group.key)?.books||[];
  const query=withoutTitleArticle(title);
  const state={...previous};
  const merged=group.books.map(b=>{const copy={...b};catalogImageChoices.set(copy,imageChoices(b));return copy});
  if(!state.work){
    const result=await lookupPage(account,title,"title-author",author,{expand:true,signal,previous:state.next});
    const hits=same(result.rows);
    mergeSearchBooks(merged,hits);
    state.next=result.more?{rows:[],cursors:result.cursors,failed:result.failed}:null;
    state.partial=!!result.failed.length;
    state.work=hits.find(b=>/^\/works\/OL\d+W$/.test(b.workKey||"")&&!state.completed?.includes(b.workKey))?.workKey;
    state.offset=0;
    if(state.work){
      // Leave space for the shared provider's one-request-per-second policy.
      await new Promise(resolve=>setTimeout(resolve,1100));
    }
  }
  if(signal.aborted)throw Error("Search cancelled");
  let retry=false;
  if(state.work){
    try{
      const data={isbn:"",externalText:1,queryMode:"title-author",query,title:query,author,editionWork:state.work,offset:state.offset};
      const page=await bounded(child=>catalogRead(account,data,child),signal,8000);
      if(!page.enabled)throw Error("Unavailable");
      const editions=page.rows.filter(b=>b.workKey===state.work&&b.editionKey&&b.catalogStatus==="external")
        .map(b=>({...bookSeed(b),catalogStatus:"external",referenceSource:"Open Library",referenceURL:b.referenceURL,workKey:b.workKey,editionKey:b.editionKey}));
      mergeSearchBooks(merged,same(editions));
      if(Number.isInteger(page.nextOffset)&&page.nextOffset>state.offset)state.offset=page.nextOffset;
      else {state.completed=[...(state.completed||[]),state.work];state.work=null;}
    }catch(e){if(signal.aborted)throw e;retry=true;state.work=null;state.next=null;}
  }
  if(signal.aborted)throw Error("Search cancelled");
  const specific=merged.filter(b=>b.isbn||b.asin||b.editionKey||b.format||b.edition);
  const books=specific.length?merged.filter(b=>specific.includes(b)||!b.workKey):merged;
  const partial=retry||state.partial;
  return {books,state,partial,done:!partial&&!state.work&&!state.next};
}
