// Public, read-only service availability. Never send account tokens or book data.
const keys=["finna","dnb","poland","wikidata","catalog","google","open","crossref","googleArt","openArt","publisherArt","otherArt","enrich"];
const closed=Object.freeze(Object.fromEntries(keys.map(k=>[k,false])));
export function policyCache(request,clock=Date.now){
 let value,expires=0,pending;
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
    if(typeof body.flags.openLibraryCoverDisplay==="boolean")next.openLibraryCoverDisplay=body.flags.openLibraryCoverDisplay;
    value=Object.freeze(next);
    expires=start+20000;
    return current()||closed;
   }).catch(()=>{value=closed;expires=clock()+5000;return closed}).finally(()=>{pending=null});
  }
  return pending;
 }
 return {read,current};
}
const service=policyCache(async()=>{
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),4000);
 try{
  const r=await fetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders",{credentials:"omit",cache:"no-store",signal:ctl.signal});
  if(!r.ok)throw Error("Provider settings unavailable");
  return await r.json();
 }finally{clearTimeout(timer)}
});
export const policy=service.read;
export const currentProviderPolicy=service.current;
export function coverKey(url){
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
 // Never pass an embedded cover/photo (potentially megabytes) to URL.
 // Build 117 added this check to render paths used by existing libraries.
 if(typeof url!=="string"||!/^https:\/\/covers\.openlibrary\.org(?::443)?\//i.test(url))return false;
 try{
  const u=new URL(url);
  return u.origin==="https://covers.openlibrary.org"&&!u.username&&!u.password&&
    /^\/b\/(?:isbn\/97[89]\d{10}|id\/[1-9]\d*)-L\.jpg$/.test(u.pathname)&&
    u.search==="?default=false"&&!u.hash;
 }catch{return false}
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
 const key=({"www.googleapis.com":"google","books.google.com":"google","openlibrary.org":"open","api.crossref.org":"crossref"})[u.hostname];
 if(signal?.aborted)throw Error("Search cancelled.");
 if(u.protocol!=="https:"||u.port||u.username||u.password||flags[key]!==true)throw Error("Book source paused.");
}


