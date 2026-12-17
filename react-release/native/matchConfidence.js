"use strict";
// Shared private bibliographic identity contract. Keep mirrored native module
// byte-for-byte synchronized. A score is rule-based confidence, not a statistical
// probability. Never automatically group merely similar titles.
const clean=value=>String(value??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
function isbn13(value){
 const s=String(value??"").replace(/[\s-]/g,"").toUpperCase();
 const sum13=x=>[...x].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0);
 if(/^97[89]\d{10}$/.test(s)&&sum13(s)%10===0)return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==="X"?10:Number(c))*(10-i),0)%11===0){const p="978"+s.slice(0,9);return p+(10-sum13(p)%10)%10}
 return "";
}
const format=value=>{
 const key=clean(value);
 if(["kindle ebook","ebook","e book","kindle"].includes(key))return "ebook";
 if(["hardcover","hardback","hard cover"].includes(key))return "hardcover";
 if(["paperback","paper back"].includes(key))return "paperback";
 if(["audiobook","audio book"].includes(key))return "audiobook";
 return key;
};
const language=value=>{const s=clean(value);return s==="en"?"english":s};
function identity(book){
 if(!book||book.demo===true||book.sourceId)return null;
 const title=clean(book.title),author=clean(book.author),isbn=book.noISBN===true?"":isbn13(book.isbn),kind=format(book.format);
 const rawAsin=String(book.asin??"").trim().toUpperCase();
 const asin=["ebook","audiobook"].includes(kind)&&/^[A-Z0-9]{10}$/.test(rawAsin)?rawAsin:"";
 if(!title||!author||title.length>400||author.length>400||kind.length>80)return null;
 const lang=language(book.language),edition=clean(book.edition),volume=clean(book.volume);
 if(lang.length>80||edition.length>120||volume.length>80)return null;
 return {title,author,isbn,asin,format:kind,language:lang,edition,volume};
}
const workKey=i=>i?JSON.stringify([i.title,i.author]):"";
// Exact edition group deliberately conservative. Explicit language/edition/volume
// differences (including unknown) do not become transitive through a bridge.
function editionKey(i){
 const id=i?.isbn?"isbn:"+i.isbn:i?.asin?"asin:"+i.asin:"";
 return id&&i.format?JSON.stringify([id,i.asin,i.title,i.author,i.format,i.language,i.edition,i.volume]):"";
}
function confidence(a,b){
 if(!a||!b)return 0;
 const sameWork=workKey(a)===workKey(b);
 const sameIsbn=!!a.isbn&&a.isbn===b.isbn,sameAsin=!!a.asin&&a.asin===b.asin;
 const sameId=sameIsbn||sameAsin;
 const conflict=["isbn","asin","format","language","edition","volume"].some(k=>a[k]&&b[k]&&a[k]!==b[k]);
 const exact=editionKey(a)&&editionKey(a)===editionKey(b);
 if(exact&&!conflict)return 100;
 if(sameWork&&sameId)return conflict?75:90;
 if(sameWork)return conflict?65:80;
 // An identifier with conflicting work metadata must be manually corrected;
 // never copy or expose a private library record to perform the comparison.
 if(sameId)return 55;
 return 0;
}
module.exports={clean,isbn13,identity,workKey,editionKey,confidence};
