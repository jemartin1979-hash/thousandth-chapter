// Public reference art only. Never use a submitted photo, user URL, or
// catalog lookup callable: that would expose private art or add DB reads.
const TTL=6*60*60*1000,EMPTY_TTL=20*60*1000,MAX_CACHE=300,MAX_BATCH=15;
function isbn13(value){
 const s=String(value??"").replace(/[\s-]/g,"").toUpperCase();
 const sum=x=>[...x].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0);
 if(/^97[89]\d{10}$/.test(s)&&sum(s)%10===0)return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==="X"?10:Number(c))*(10-i),0)%11===0){
  const p="978"+s.slice(0,9);return p+((10-sum(p)%10)%10);
 }
 return "";
}
const identity=value=>typeof value==="string"?value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim():"";
function publicArt(value){
 try{
  const u=new URL(value);
  if(!["http:","https:"].includes(u.protocol)||u.hostname!=="covers.openlibrary.org"||u.port||u.username||u.password||u.hash)return null;
  const path=u.pathname.match(/^\/b\/(id|isbn)\/([0-9X]+)-[SML]\.jpg$/i);
  if(!path)return null;
  const base="https://covers.openlibrary.org/b/"+path[1]+"/"+path[2];
  return {thumbnail:base+"-M.jpg?default=false",large:base+"-L.jpg?default=false"};
 }catch{return null}
}
function publicRecord(payload,isbn){
 const row=payload?.["ISBN:"+isbn];
 if(!row||!Array.isArray(row.authors)||!identity(row.title))return null;
 const ids=[...(Array.isArray(row.identifiers?.isbn_13)?row.identifiers.isbn_13:[]),...(Array.isArray(row.identifiers?.isbn_10)?row.identifiers.isbn_10:[])];
 if(!ids.some(id=>isbn13(id)===isbn))return null;
 const author=row.authors.map(a=>typeof a?.name==="string"?a.name:"").filter(Boolean).join(", ");
 if(!identity(author))return null;
 const art=[row.cover?.medium,row.cover?.large,row.cover?.small].map(publicArt).find(Boolean);
 // Reject an ISBN-keyed artwork URL for a different ISBN even if the response key matches.
 if(!art||(/\/b\/isbn\//.test(art.thumbnail)&&isbn13(art.thumbnail.match(/\/b\/isbn\/([^/]+)-M\.jpg/)?.[1])!==isbn))return null;
 return {title:row.title,author,...art};
}
export function matchingReviewCover(record,references){
 const id=isbn13(record?.isbn),ref=references?.[id];
 if(!ref||!identity(record?.title)||!identity(record?.author))return null;
 return identity(ref.title)===identity(record.title)&&identity(ref.author)===identity(record.author)?ref:null;
}
async function requestPublic(url){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const flags=await require("./providerPolicy").policy();
  if(!flags.open||!flags.openArt)throw Error("Cover previews paused");
  const r=await fetch(url,{redirect:"error",signal:controller.signal,credentials:"omit",headers:{Accept:"application/json"}});
  if(!r.ok)throw Error("Public cover lookup unavailable");
  return await r.json();
 }finally{clearTimeout(timer)}
}
export function createReviewCoverLookup(request=requestPublic,now=Date.now){
 const cache=new Map(),pending=new Map();
 return async records=>{
  // Bounded to the server's 15-item review page. Do not query ISBNs for
  // incomplete proposals or send titles, authors, owner identifiers, or tokens.
  const ids=[...new Set((records||[]).filter(r=>identity(r?.title)&&identity(r?.author)).map(r=>isbn13(r?.isbn)).filter(Boolean))].slice(0,MAX_BATCH);
  const missing=ids.filter(id=>!pending.has(id)&&(!cache.has(id)||cache.get(id).until<=now()));
  if(missing.length){
   const url="https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys="+encodeURIComponent(missing.map(id=>"ISBN:"+id).join(","));
   // A shared in-flight request also prevents another request on quick
   // back/forward navigation. Lookup failures are not cached as missing art.
   const job=Promise.resolve().then(()=>request(url)).then(payload=>{
    for(const id of missing){
     const entry=publicRecord(payload,id);cache.delete(id);cache.set(id,{entry,until:now()+(entry?TTL:EMPTY_TTL)});
    }
    while(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value);
   }).catch(()=>{}).finally(()=>{for(const id of missing)pending.delete(id)});
   for(const id of missing)pending.set(id,job);
  }
  await Promise.all([...new Set(ids.map(id=>pending.get(id)).filter(Boolean))]);
  return Object.fromEntries(ids.map(id=>[id,cache.get(id)?.until>now()?cache.get(id).entry:null]));
 };
}
export const lookupReviewCovers=createReviewCoverLookup();
