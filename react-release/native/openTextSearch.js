// User-triggered text lookups for already-enabled factual metadata sources.
// Do not request covers, descriptions, reviews, or personal library data.
import {cleanISBN,normISBN,validISBN} from "../port/core";
import {cleanSearchText} from "./catalog";

const SIZE=20;
const text=x=>typeof x==="string"?x.trim().slice(0,400):"";
const name=x=>{
  const raw=text(x).replace(/,?\s*\b\d{4}\s*[-–].*$/,"").trim().replace(/,$/,"");
  const parts=raw.split(",").map(x=>x.trim()).filter(Boolean);
  return parts.length===2?parts[1]+" "+parts[0]:raw;
};
function matchesAuthor(actual,wanted){
  if(!wanted)return true;
  const a=cleanSearchText(actual).split(" ").filter(Boolean),w=cleanSearchText(wanted).split(" ").filter(Boolean);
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
  const fields=["title","nonPresenterAuthors","isbns","languages","year","institutions"];
  // Explicit author/title field, or advanced AND syntax for both. Search
  // ordinary English-language books; metadata license is CC0, not artwork.
  const params=title&&author?
    [["bool0[]","AND"],["lookfor0[]",title],["type0[]","Title"],["lookfor0[]",author],["type0[]","Author"],["join","AND"]]:
    [["lookfor",author||title||q],["type",author?"Author":title?"Title":"AllFields"]];
  params.push(["filter[]",'format:"0/Book/"'],["filter[]","language:eng"],["lng","en-gb"],["page",Math.floor(start/SIZE)+1],["limit",SIZE],...fields.map(k=>["field[]",k]));
  const data=await request("https://api.finna.fi/v1/search?"+pairs(params));
  if(!Array.isArray(data?.records)||data.status==="ERROR")throw Error("Finna unavailable.");
  const rows=[];
  for(const item of data.records){
    const title=text(item.title);
    const writers=(Array.isArray(item.nonPresenterAuthors)?item.nonPresenterAuthors:[]).map(a=>name(a?.name)).filter(Boolean);
    const chosen=author?writers.filter(x=>matchesAuthor(x,author)):writers;
    if(!title||!chosen.length)continue;
    const isbn=exactEdition(item.isbns),year=String(item.year||"").match(/^\d{4}$/)?.[0]||"";
    const institutions=(Array.isArray(item.institutions)?item.institutions:[]).map(x=>text(x?.translated)).filter(Boolean).slice(0,3);
    rows.push({title,author:[...new Set(chosen)].join(", "),...(isbn?{isbn}:{}),...(year?{published:year}:{}),
      language:"English",referenceSource:["Finna",...institutions,"OCLC (where supplied)"].join(" · ")});
  }
  return result(rows,data.records.length,data.resultCount);
}
export async function crossrefText(terms,start,request){
  const {title,author,q}=terms;
  const params=[["filter","type:book,type:monograph"],["rows",SIZE],["offset",Math.max(0,start)],
    ["select","title,author,ISBN,publisher,published,type"],["mailto","support@thethousandthchapter.com"]];
  if(author)params.push(["query.author",author]);
  if(title||!author)params.push(["query.bibliographic",title||q]);
  const data=await request("https://api.crossref.org/works?"+pairs(params));
  if(!Array.isArray(data?.message?.items))throw Error("Crossref unavailable.");
  const rows=[];
  for(const item of data.message.items){
    if(!["book","monograph"].includes(item.type))continue;
    const title=text(item.title?.[0]),writers=(Array.isArray(item.author)?item.author:[]).map(a=>name(a.name||[a.given,a.family].filter(Boolean).join(" "))).filter(Boolean);
    if(!title||!writers.length||author&&!writers.some(x=>matchesAuthor(x,author)))continue;
    const isbn=exactEdition(item.ISBN),year=item.published?.["date-parts"]?.[0]?.[0];
    rows.push({title,author:writers.join(", "),...(isbn?{isbn}:{}),...(Number.isInteger(year)?{published:String(year)}:{}),publisher:text(item.publisher),referenceSource:"Crossref"});
  }
  return result(rows,data.message.items.length,data.message["total-results"]);
}
