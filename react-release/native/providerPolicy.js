// Public, read-only service availability. Never send account tokens or book data.
const keys=["finna","dnb","poland","wikidata","catalog","google","open","crossref","googleArt","openArt","publisherArt","otherArt","enrich"];
const closed=Object.freeze(Object.fromEntries(keys.map(k=>[k,false])));
export function policyCache(request,clock=Date.now){
 let value,expires=0,pending,failed=false;
 const listeners=new Set();
 const notify=()=>{for(const fn of [...listeners])try{fn()}catch{}};
 function current(){
  const now=clock();
  return now>=expires-20000&&now<expires?value:null;
 }
 async function read(){
  if(current())return value;
  if(!pending){
   const start=clock();
   pending=Promise.resolve().then(request).then(body=>{
    if(!Number.isSafeInteger(body?.revision)||body.revision<0||
       keys.some(k=>typeof body.flags?.[k]!=="boolean"))throw Error("Invalid policy");
    const next=Object.fromEntries(keys.map(k=>[k,body.flags[k]]));
    if(["isbnio","datacite"].every(k=>typeof body.flags[k]==="boolean")){
     next.isbnio=body.flags.isbnio;next.datacite=body.flags.datacite;next.routerRevision=body.revision;
    }
    // Build 117 direct-display capability. Legacy Open Library policy remains
    // unchanged, and older servers cannot enable this new route.
    if(typeof body.flags.audioSilo==="boolean")next.audioSilo=body.flags.audioSilo;
    if(typeof body.flags.openLibraryCoverDisplay==="boolean")next.openLibraryCoverDisplay=body.flags.openLibraryCoverDisplay;
    if(body.flags.googleFallback===true)next.googleFallback=true;
    value=Object.freeze(next);failed=false;
    expires=start+20000;notify();
    return current()||closed;
   }).catch(()=>{value=closed;failed=true;expires=clock()+5000;notify();return closed}).finally(()=>{pending=null});
  }
  return pending;
 }
 function subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
 // Recover from an initial transient fetch only on a later real interaction,
 // with the existing failure cooldown and one shared inflight request.
 function retryOnInteraction(){if(failed&&!current()&&listeners.size)return read();}
 return {read,current,subscribe,retryOnInteraction};
}
const service=policyCache(async()=>{
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),4000);
 try{
  // The real React Native Android request with the previous browser-style
  // options returned HTTP 400 from the public policy endpoint, while an
  // explicit anonymous GET accepting JSON returned HTTP 200. Use that exact
  // request shape on native; browser clients retain explicit cache bypass.
  // The endpoint itself responds Cache-Control: no-store. The policy cache's
  // validation, 20s lifetime, abort deadline and fail-closed behavior remain.
  const options={method:"GET",credentials:"omit",headers:{Accept:"application/json"},signal:ctl.signal};
  if(typeof document!=="undefined")options.cache="no-store";
  const r=await fetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders",options);
  if(!r.ok)throw Error("Provider settings unavailable");
  return await r.json();
 }finally{clearTimeout(timer)}
});
export const policy=service.read;
export const currentProviderPolicy=service.current;
export const subscribeProviderPolicy=service.subscribe;
export const retryProviderPolicyOnInteraction=service.retryOnInteraction;
// Native React Native URL implementations and browser URL parsers need not
// expose the same getters. Match only the exact Open Library HTTPS image
// syntax; never parse megabyte photo strings or accept arbitrary redirects.
export function parseOpenLibraryImage(raw){
 if(typeof raw!=="string"||raw.length>256||/\s/.test(raw))return null;
 const m=/^https:\/\/covers\.openlibrary\.org(?::443)?\/b\/(id|isbn|olid)\/([a-z0-9]+)-([SML])\.jpg(\?default=false)?$/i.exec(raw);
 if(!m)return null;
 const kind=m[1].toLowerCase(),id=m[2].toUpperCase(),size=m[3].toUpperCase();
 if(!(kind==="id"?/^[1-9]\d*$/.test(id):kind==="isbn"?/^(?:97[89]\d{10}|\d{9}[\dX])$/.test(id):/^OL[1-9]\d*M$/.test(id)))return null;
 return {kind,id,size,missing:!!m[4]};
}
export function coverKey(url){
 if(parseOpenLibraryImage(url))return "openArt";
 if(!url||/^(data:image\/|file:|blob:|content:)/i.test(url))return null;
 try{
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password||u.port)return "blocked";
  const host=u.hostname.replace(/\.$/,"");
  if(/^books\.google\.(?:com|[a-z]{2}|(?:com|co)\.[a-z]{2})$/.test(host))return "googleArt";
  switch(host){
   case "covers.openlibrary.org":return "openArt";
   case "books.google.com":case "books.googleusercontent.com":return "googleArt";
   case "images.penguinrandomhouse.com":return "publisherArt";
   default:return "otherArt";
  }
 }catch{return "blocked"}
}
export function directOpenLibrary(url){
 const parsed=parseOpenLibraryImage(url);
 // Canonical delivery only. No arbitrary query, fragment, userinfo, work ID
 // or alternate source. OLID is an exact saved edition, not a work search.
 return !!parsed&&parsed.size==="L"&&parsed.missing&&
  (parsed.kind!=="isbn"||/^97[89]\d{10}$/.test(parsed.id))&&
  url==="https://covers.openlibrary.org/b/"+parsed.kind+"/"+parsed.id+"-L.jpg?default=false";
}
export function coverAllowed(key,url,flags){
 return !key||!!flags?.[key]||
  (key==="openArt"&&directOpenLibrary(url)&&flags?.openLibraryCoverDisplay===true);
}
export async function allowedCover(url){
 const key=coverKey(url);
 return !key||coverAllowed(key,url,await policy());
}
export function visibleCover(url){
 const key=coverKey(url);
 return coverAllowed(key,url,service.current());
}
export async function allowMetadata(url,signal){
 const u=new URL(url),flags=await policy();
 const key=({"www.googleapis.com":"google","books.google.com":"google","openlibrary.org":"open","api.crossref.org":"crossref","meta.audiosilo.app":"audioSilo","api.datacite.org":"datacite","api.finna.fi":"finna"})[u.hostname];
 if(signal?.aborted)throw Error("Search cancelled.");
 if(u.protocol!=="https:"||u.port||u.username||u.password||flags[key]!==true||key==="audioSilo"&&u.pathname!=="/abs/en/search"||key==="datacite"&&u.pathname!=="/dois"||key==="finna"&&u.pathname!=="/v1/search")throw Error("Book source paused.");
}


