// Factual fields only. Never retain source pixels, page prose, links, or account data.
const {cleanISBN,validISBN,normISBN}=require("../port/core");
const labels={isbn:"ISBN",title:"Title",author:"Author",publisher:"Publisher",published:"Publication Date",series:"Series",pages:"Page Count",format:"Format",language:"Language",edition:"Edition"};
const aliases={
 isbn:"isbn(?:[- ]?1[03])?",title:"(?:book )?title",author:"authors?",publisher:"(?:imprint(?: publisher)?|publisher)",published:"(?:publication date|publish date|release date|on sale|published)",series:"series",pages:"(?:page count|number of pages|pages)",format:"(?:book format|binding|format)",language:"language",edition:"edition"
};
const prefix=Object.entries(aliases).map(([key,re])=>({key,re:new RegExp("^"+re+"(?:\\s*[:–—]\\s*|\\s+|$)","i")}));
// UI icons can be misrecognized as punctuation, a short token such as "TI,",
 // or a bracketed digit. Strip only a short, unmistakably noisy prefix before
 // an exact known label; never search an arbitrary prose sentence for fields.
function labelled(line){
 const direct=source=>{
  for(const {key,re} of prefix){
   const m=source.match(re);
   if(m)return {key,rest:source.slice(m[0].length).trim()};
  }
  return null;
 };
 const hit=direct(line);if(hit)return hit;
 const split=line.match(/^((?:[^A-Za-z0-9\s]|\d){1,8}|[A-Z]{1,3}[,.)\]])\s+/);
 return split?direct(line.slice(split[0].length)):null;
}
const excluded=/^(?:product details|product dimensions|age range|editorial reviews|customer reviews|overview|read more|description|about the (?:book|author)|price|dimensions|isbn[- ]?1[03]|publication date|page count|publisher|format|series|language|edition|title|authors?)\s*[:–—]?\s*$/i;
const text=v=>String(v??"").trim().replace(/\s+/g," ").slice(0,180);
function canonISBN(v){
 const raw=String(v??"").trim();
 if(!/^[0-9Xx -]+$/.test(raw))return "";
 const id=cleanISBN(raw);return validISBN(id)?normISBN(id):"";
}
function date(v){
 let s=text(v),m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/),d;
 if(m)s=m[3]+"-"+m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0");
 const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
 m=s.match(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
 if(m){const n=months.findIndex(x=>x===m[1].toLowerCase()||x.slice(0,3)===m[1].toLowerCase());if(n<0)return "";s=m[3]+"-"+String(n+1).padStart(2,"0")+"-"+m[2].padStart(2,"0");}
 if(/^\d{4}$/.test(s))return Number(s)>0?s:"";
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return "";
 d=new Date(s+"T00:00:00Z");return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s?s:"";
}
function normalize(k,v){
 const s=text(v);
 if(!s||excluded.test(s)||s.includes("://")||s.includes("@"))return "";
 if(k==="isbn")return canonISBN(s);
 if(k==="published")return date(s);
 if(k==="pages"){const m=s.match(/^(\d{1,5})(?:\s+pages?)?$/i);return m&&Number(m[1])>0?String(Number(m[1])):"";}
 if(k==="format"){return ({"hardcover":"Hardcover","hardback":"Hardcover","paperback":"Paperback","trade paperback":"Paperback","mass market paperback":"Mass market paperback","ebook":"eBook","e-book":"eBook","kindle ebook":"Kindle eBook","audiobook":"Audiobook","audio book":"Audiobook"})[s.toLowerCase()]||"";}
 // Never guess titles from unrelated prose, navigation, or advertisements.
 if(/[!?]$/.test(s)||s.length>120)return "";
 return s;
}
// Group text fragments from adjacent columns into visual rows. Native
// recognizers return normalized bounding boxes; OCR's reading order alone
// can otherwise concatenate the labels separately from the values.
function visualRows(input){
 if(typeof input==="string")return input.slice(0,24000).split(/\r?\n/).map(text).filter(Boolean).slice(0,300);
 if(!Array.isArray(input))return [];
 const parts=input.slice(0,400).filter(x=>typeof x?.text==="string"&&[x.left,x.top,x.right,x.bottom].every(v=>Number.isFinite(v)&&v>=0&&v<=1.01)&&x.right>x.left&&x.bottom>x.top).map(x=>({...x,text:text(x.text)})).filter(x=>x.text);
 const rows=[];
 for(const p of parts.sort((a,b)=>a.top-b.top||a.left-b.left)){
  const mid=(p.top+p.bottom)/2;
  const r=rows.find(r=>Math.abs(r.mid-mid)<=Math.min(r.height,p.bottom-p.top)*0.55);
  if(r)r.parts.push(p);else rows.push({mid,height:p.bottom-p.top,parts:[p]});
 }
 return rows.sort((a,b)=>a.mid-b.mid).map(r=>r.parts.sort((a,b)=>a.left-b.left).map(x=>x.text).join(" "));
}
function extractScreenshot(input){
 const rows=visualRows(input),found={};
 const add=(key,value)=>{const v=normalize(key,value);if(!v)return;(found[key]??=[]);if(!found[key].includes(v))found[key].push(v);};
 // A checksum-valid standalone ISBN fragment remains safe even when OCR places
 // an unrelated decoration in the same visual row. Multiple ISBNs still conflict.
 if(Array.isArray(input))for(const fragment of input.slice(0,400)){
  if(typeof fragment?.text==="string"&&canonISBN(fragment.text))add("isbn",fragment.text);
 }
 for(let i=0;i<rows.length;i++){
  const line=rows[i];
  const field=labelled(line);
  if(field){
   if(field.rest)add(field.key,field.rest);
   else if(rows[i+1]&&!labelled(rows[i+1]))add(field.key,rows[i+1]);
  }
  // A standalone ISBN is safe to use only if its checksum passes.
  if(canonISBN(line))add("isbn",line);
  if(/^\d{1,5}\s+pages?$/i.test(line))add("pages",line);
  if(/^by\s+[^\d]{2,90}$/i.test(line)){
   add("author",line.slice(3));
   const prior=rows[i-1]||"";
   if(prior&&prior.length<=100&&!labelled(prior)&&
      !/https?:|[<>$%]|\b(?:search|shipping|sign in|wishlist|reviews|read more|shop now|find a store)\b/i.test(prior))add("title",prior);
  }
 }
 return found;
}
function combineFields(existing,incoming){
 const output={};
 for(const key of Object.keys(labels)){
  const vals=[...new Set([...(existing[key]||[]),...(incoming[key]||[])])];
  if(vals.length)output[key]=vals;
 }
 return output;
}
function screenshotPatch(found,selected,book){
 const expected=canonISBN(book?.isbn),identified=found.isbn||[];
 if(identified.length>1||(expected&&identified.length&&expected!==identified[0]))throw Error("This screenshot belongs to a different ISBN. Choose screenshots of the same edition.");
 const patch={};
 for(const key of Object.keys(labels)){
  if(selected[key]!==true||found[key]?.length!==1)continue;
  const value=normalize(key,found[key][0]);
  if(!value)continue;
  patch[key]=key==="pages"?Number(value):value;
  if(key==="isbn")patch.noISBN=false;
 }
 return patch;
}
module.exports={labels,canonISBN,visualRows,extractScreenshot,combineFields,screenshotPatch};
