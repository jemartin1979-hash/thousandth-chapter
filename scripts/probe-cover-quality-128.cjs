"use strict";
// Read public provider responses only, no database access or saved artwork.
const {rowsFrom}=require("../functions/open-library-text");
const {candidate}=require("../functions/catalog-candidates");
const isbn13=x=>candidate({title:"Fixture",author:"Fixture",isbn:x})?.record.isbn||"";
const fields="key,title,author_name,first_publish_year,editions,editions.key,editions.title,editions.isbn,editions.publish_date,editions.publisher,editions.language";
const headers={"User-Agent":"The Thousandth Chapter (support@thethousandthchapter.com)"};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function cover(url,book){
 const started=Date.now();
 try{
  const r=await fetch(url,{method:"HEAD",headers,signal:AbortSignal.timeout(10000),redirect:"follow"});
  console.log(JSON.stringify({title:book.title,kind:url.includes("/olid/")?"exact edition OLID":"exact ISBN",hasISBN:!!book.isbn,status:r.status,type:r.headers.get("content-type"),length:r.headers.get("content-length"),ms:Date.now()-started}));
 }catch(e){console.log(JSON.stringify({title:book.title,error:e.name,ms:Date.now()-started}));}
}
(async()=>{
 const r=await fetch("https://openlibrary.org/search.json?"+new URLSearchParams({author:"Danielle Steel",limit:"20",fields}),{headers,signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("Provider status "+r.status);
 const rows=rowsFrom(await r.json(),isbn13,"Danielle Steel");
 const eligible=rows.filter(b=>/^\/books\/OL\d+M$/.test(b.editionKey));
 const sample=[...eligible.filter(b=>!b.isbn).slice(0,2),...eligible.filter(b=>b.isbn).slice(0,2)];
 for(const b of sample){
  await delay(1100);
  await cover("https://covers.openlibrary.org/b/olid/"+b.editionKey.slice(7)+"-L.jpg?default=false",b);
  if(b.isbn){await delay(1100);await cover("https://covers.openlibrary.org/b/isbn/"+b.isbn+"-L.jpg?default=false",b);}
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
