import {cleanISBN,validISBN,normISBN} from "../port/core";
import {fetchJSON} from "./catalog";
import {bounded,lookupPage} from "./search";

const safeText=(value,max=300)=>typeof value==="string"?value.trim().slice(0,max):"";
const normalized=value=>safeText(value).toLowerCase().replace(/\s+/g," ");
const validCode=value=>typeof value==="string"&&/^[\dXx -]+$/.test(value)&&validISBN(cleanISBN(value));
export function boxedSetMetadata(isbn, rows=[], edition=null){
 const code=normISBN(isbn);
 const matches=rows.filter(b=>validCode(b.isbn)&&normISBN(b.isbn)===code&&safeText(b.title));
 const exact=edition&&[...(Array.isArray(edition.isbn_13)?edition.isbn_13:[]),...(Array.isArray(edition.isbn_10)?edition.isbn_10:[])].some(v=>validCode(v)&&normISBN(v)===code)?edition:null;
 const named=matches.find(b=>safeText(b.author))||matches[0];
 const name=safeText(named?.title)||safeText(exact?.title);
 const author=safeText(named?.author);
 // A table of contents can also contain chapters. Offer candidate titles only
 // for explicitly identified sets, never create books or confirm contents.
 const isSet=/\b(?:box(?:ed)?\s*set|boxset|trilogy|tetralogy|omnibus|complete\s+(?:series|collection)|\d+[- ](?:book|volume)\s+(?:set|collection))\b/i.test([name,exact?.title,exact?.subtitle].filter(Boolean).join(" "));
 const contents=[],seen=new Set();
 if(isSet&&Array.isArray(exact?.table_of_contents)){
  for(const item of exact.table_of_contents.slice(0,200)){
   if(!item||typeof item!=="object"||Number(item.level)>1)continue;
   const title=safeText(item.title),label=safeText(item.label);
   if(!title||/^(?:chapter\b|part\b|section\b|introduction\b|foreword\b|preface\b|prologue\b|epilogue\b|acknowledg|appendix\b|index\b|contents\b)/i.test(title)||/^(?:chapter|section)\b/i.test(label)||normalized(title)===normalized(name)||seen.has(normalized(title)))continue;
   const raw=item.isbn;
   if(validCode(raw)&&normISBN(raw)===code)continue;
   seen.add(normalized(title));
   contents.push({title,author:safeText(item.author),isbn:validCode(raw)?normISBN(raw):"",volume:""});
  }
 }
 return {name,author,contents};
}
export async function lookupBoxSet(account,isbn,signal){
 if(!validCode(isbn))throw Error("Enter a valid boxed-set ISBN.");
 const code=normISBN(isbn);
 const [page,edition]=await Promise.allSettled([
  lookupPage(account,code,"isbn","",{signal,timeout:6000,recoverEdition:true}),
  bounded(child=>fetchJSON("https://openlibrary.org/isbn/"+code+".json",child),signal,6000)
 ]);
 if(signal?.aborted)throw Error("Search cancelled.");
 const result=boxedSetMetadata(code,page.status==="fulfilled"?page.value.rows:[],edition.status==="fulfilled"?edition.value:null);
 return {...result,failed:page.status==="rejected"||page.value?.failed?.length>0||edition.status==="rejected"};
}
export function addBoxContents(members,contents,outerISBN){
 const out=[...members],ids=new Set(members.map(m=>String(m.id)));
 for(const item of contents){
  if(out.length>=200)break;
  const isbn=item.isbn&&validCode(item.isbn)?normISBN(item.isbn):"";
  if(isbn&&isbn===normISBN(outerISBN))continue;
  if(out.some(m=>(isbn&&validCode(m.isbn)&&normISBN(m.isbn)===isbn)||normalized(m.title)===normalized(item.title)))continue;
  let id="box-"+Date.now().toString(36)+"-"+out.length;
  while(ids.has(id))id+="-";
  ids.add(id);out.push({id,title:item.title,author:item.author||"",isbn,volume:item.volume||""});
 }
 return out;
}
