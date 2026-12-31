// User-triggered text lookups for already-enabled factual metadata sources.
// Do not request covers, descriptions, reviews, or personal library data.
import {cleanISBN,normISBN,validISBN} from "../port/core";
import {cleanSearchText,autoWords} from "./catalog";

const SIZE=20;
const text=x=>typeof x==="string"?x.trim().slice(0,400):"";
const name=x=>{
  const raw=text(x).replace(/,?\s*\b\d{4}\s*[-–].*$/,"").trim().replace(/,$/,"");
  const parts=raw.split(",").map(x=>x.trim()).filter(Boolean);
  return parts.length===2?parts[1]+" "+parts[0]:raw;
};
function matchesAuthor(actual,wanted){
  if(!wanted)return true;
  const a=autoWords(actual),w=autoWords(wanted);
  return w.length>0&&w.every(x=>a.includes(x));
}
function exactEdition(ids){
  const found=new Set((Array.isArray(ids)?ids:[]).flatMap(x=>{
    const m=typeof x==="string"&&x.match(/^\s*((?:97[89][\d -]{10,23}|[\d -]{9,20}[\dXx]))(?=\s*(?:\(|$))/);
    const v=m&&cleanISBN(m[1]);
    return v&&validISBN(v)?[normISBN(v)]:[];
  }));
  // Multiple distinct ISBNs are ambiguous. Never attach a random edition ID.
  return found.size===1?[...found][0]:"";
}
const pairs=items=>items.map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");
function result(rows,count,total){
  return {rows,count,total:Number.isFinite(total)?total:undefined};
}
export async function finnaText(terms,start,request){
  const {title,author,q}=terms;
  const fields=["title","nonPresenterAuthors","isbns","languages","year","institutions","formats"];
  // Explicit author/title field, or advanced AND syntax for both. Search
  // English-language books and spoken editions; metadata license is CC0, not artwork.
  const params=title&&author?
    [["bool0[]","AND"],["lookfor0[]",title],["type0[]","Title"],["lookfor0[]",author],["type0[]","Author"],["join","AND"]]:
    [["lookfor",author||title||q],["type",author?"Author":title?"Title":"AllFields"]];
  params.push(["filter[]","language:eng"],["lng","en-gb"],["page",Math.floor(start/SIZE)+1],["limit",SIZE],...fields.map(k=>["field[]",k]));
  const data=await request("https://api.finna.fi/v1/search?"+pairs(params));
  if(!Array.isArray(data?.records)||data.status==="ERROR")throw Error("Finna unavailable.");
  const rows=[];
  for(const item of data.records){
    // Finna classifies some spoken books under Sound. Inspect the
    // record's own format hierarchy; never label a music CD an audiobook.
    const tags=(Array.isArray(item.formats)?item.formats:[]).flatMap(f=>typeof f==="string"?[f]:[f?.value,f?.translated])
      .filter(Boolean).map(v=>text(v).toLowerCase().replace(/[ _-]/g,""));
    const audio=tags.some(v=>/audiobook|talkingbook|spokenwordbook|äänikirja/.test(v));
    const digital=tags.some(v=>/ebook|electronicbook|epub|ekirja/.test(v));
    if(tags.length&&!audio&&!digital&&!tags.some(v=>/(^|\/)book(\/|$)/.test(v)))continue;
    const format=audio?"Audiobook":digital?"eBook":"";
    const title=text(item.title);
    const writers=(Array.isArray(item.nonPresenterAuthors)?item.nonPresenterAuthors:[]).map(a=>name(a?.name)).filter(Boolean);
    const chosen=author?writers.filter(x=>matchesAuthor(x,author)):writers;
    if(!title||!chosen.length)continue;
    const isbn=exactEdition(item.isbns),year=String(item.year||"").match(/^\d{4}$/)?.[0]||"";
    const institutions=(Array.isArray(item.institutions)?item.institutions:[]).map(x=>text(x?.translated)).filter(Boolean).slice(0,3);
    rows.push({title,author:[...new Set(chosen)].join(", "),...(isbn?{isbn}:{}),...(year?{published:year}:{}),
      language:"English",...(format?{format}:{}),referenceSource:["Finna",...institutions,"OCLC (where supplied)"].join(" · ")});
  }
  return result(rows,data.records.length,data.resultCount);
}
export async function crossrefText(terms,start,request){
  const {title,author,q}=terms;
  const params=[["filter","type:book,type:monograph"],["rows",SIZE],["offset",Math.max(0,start)],
    ["mailto","support@thethousandthchapter.com"]];
  if(author)params.push(["query.author",author]);
  if(title||!author)params.push(["query.bibliographic",title||q]);
  // Crossref rejects isbn-type in select. Only extract factual book fields from the response.
  const data=await request("https://api.crossref.org/works?"+pairs(params));
  if(!Array.isArray(data?.message?.items))throw Error("Crossref unavailable.");
  const rows=[];
  for(const item of data.message.items){
    if(!["book","monograph"].includes(item.type))continue;
    const title=text(item.title?.[0]),writers=(Array.isArray(item.author)?item.author:[]).map(a=>name(a.name||[a.given,a.family].filter(Boolean).join(" "))).filter(Boolean);
    if(!title||!writers.length||author&&!writers.some(x=>matchesAuthor(x,author)))continue;
    const isbn=exactEdition(item.ISBN),year=item.published?.["date-parts"]?.[0]?.[0];
    const common={title,author:writers.join(", "),...(Number.isInteger(year)?{published:String(year)}:{}),publisher:text(item.publisher),...(text(item.language)?{language:text(item.language)}:{}),referenceSource:"Crossref"};
    const typed=new Map();
    for(const entry of (Array.isArray(item["isbn-type"])?item["isbn-type"]:[])){
      const id=exactEdition([entry?.value]);
      if(!id||!["electronic","print"].includes(entry?.type))continue;
      typed.set(id,typed.has(id)&&typed.get(id)!==entry.type?"unknown":entry.type);
    }
    if(typed.size)for(const value of (Array.isArray(item.ISBN)?item.ISBN:[])){
      const id=exactEdition([value]);if(id&&!typed.has(id))typed.set(id,"unknown");
    }
    if(typed.size)for(const [id,type] of typed)rows.push({...common,isbn:id,...(type==="electronic"?{format:"eBook"}:{})});
    else rows.push({...common,...(isbn?{isbn}:{})});
  }
  return result(rows,data.message.items.length,data.message["total-results"]);
}


// DataCite is opt-in via provider policy. Require explicit digital format
// evidence and a single edition ISBN, never borrow a related print ISBN.
export async function dataciteText({title,author,q},start,request){
  const words=v=>cleanSearchText(text(v)).split(/\s+/).filter(Boolean).map(w=>'"'+w.replace(/[^\p{L}\p{N}]/gu,"")+'"').join(" AND ");
  const clauses=['(types.resourceTypeGeneral:Book OR types.resourceType:"audiobook" OR types.resourceType:"ebook" OR types.resourceType:"audio book")'];
  if(title||!author)clauses.push("titles.title:("+words(title||q)+")");
  if(author)clauses.push("creators.name:("+words(author)+")");
  const params=[["query",clauses.join(" AND ")],["page[size]",SIZE],["page[number]",1+Math.floor(start/SIZE)]];
  const data=await request("https://api.datacite.org/dois?"+pairs(params));
  if(!Array.isArray(data?.data))throw Error("DataCite unavailable.");
  const rows=[];
  for(const record of data.data){
    const a=record?.attributes;
    if(!a||!/^en(g|[-_][a-z]+)?$/i.test(text(a.language)))continue;
    const title=text(a.titles?.[0]?.title);
    const authors=(Array.isArray(a.creators)?a.creators:[]).map(c=>name(c?.name)).filter(Boolean);
    if(!title||!authors.length||author&&!authors.some(x=>matchesAuthor(x,author)))continue;
    const tags=[a.types?.resourceType,...(Array.isArray(a.formats)?a.formats:[])].map(x=>text(x).toLowerCase().replace(/[ _-]/g,""));
    const audio=tags.some(t=>/^(audiobook|talkingbook|spokenwordbook)$/.test(t));
    const ebook=tags.some(t=>/^(ebook|electronicbook|epub|application\/epub\+zip)$/.test(t));
    if(audio===ebook)continue;
    const ids=[a.identifiers,a.alternateIdentifiers].filter(Array.isArray).flat()
      .filter(i=>/^isbn(?:-?1[03])?$/i.test(i?.identifierType||i?.alternateIdentifierType))
      .map(i=>i.identifier||i.alternateIdentifier);
    const isbn=exactEdition(ids);
    if(isbn)rows.push({title,author:authors.join(", "),isbn,language:"English",format:audio?"Audiobook":"eBook",referenceSource:"DataCite"});
  }
  return result(rows,data.data.length,data.meta?.total);
}

// AudioSilo Meta CC0 recording facts only. The provider also returns
// community descriptions and third-party images. Never copy those fields.
export async function audioSiloText({title,author,q},start,request){
  const query=text(title||(!author?q:""));
  if(start||!query)return result([],0,0);
  const params=[["query",query]];
  if(author)params.push(["author",text(author)]);
  const data=await request("https://meta.audiosilo.app/abs/en/search?"+pairs(params));
  if(!Array.isArray(data?.matches))throw Error("AudioSilo unavailable.");
  const rows=[];
  for(const m of data.matches.slice(0,10)){
    if(!/^(?:en|eng|english|en[-_][a-z]+)$/i.test(text(m?.language)))continue;
    const title=text(m.title),writer=name(m.author),narrator=text(m.narrator);
    if(!title||!writer||!matchesAuthor(writer,author))continue;
    const id=text(m.asin).toUpperCase(),asin=/^B[A-Z0-9]{9}$/.test(id)?id:"";
    const isbn=exactEdition([m.isbn]);
    const duration=Number.isSafeInteger(m.duration)&&m.duration>0?String(m.duration):"";
    if(!asin&&(!isbn||!narrator&&!duration))continue;
    rows.push({title,author:writer,format:"Audiobook",language:"English",referenceSource:"AudioSilo Meta",
      ...(asin?{asin}:{}),...(isbn?{isbn}:{}),...(narrator?{narrator}:{}),...(duration?{durationMinutes:duration}:{}),
      publisher:text(m.publisher),published:/^\d{4}$/.test(m.publishedYear)?String(m.publishedYear):""});
  }
  return result(rows,rows.length,rows.length);
}
