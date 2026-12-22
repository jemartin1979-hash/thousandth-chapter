import {cleanISBN,normISBN,validISBN} from "../port/core";
import {ownsCopy,seriesState,setKind} from "./rules";

// No repository, network client or account identifiers belong in the trip.
export function newTrip(){
  return {items:new Map(),cart:new Map(),skipped:new Map(),budget:"",spent:0,purchases:0,unpriced:0};
}
export function isbnKey(value){
  const raw=String(value??"").trim();
  return /^[0-9Xx -]+$/.test(raw)&&validISBN(cleanISBN(raw))?normISBN(raw):"";
}
export function cents(text){
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(text))return null;
  const [d,f=""]=text.split(".");
  return Number(d)*100+Number(f.padEnd(2,"0"));
}
export const dollars=n=>"$"+(n/100).toFixed(2);
export function summary(map){
  let amount=0,unknown=0;
  for(const item of map.values()){
    const n=cents(item.price);
    if(n===null)unknown++;else amount+=n;
  }
  return {amount,unknown};
}
// Build lazily on the first Shop visit. The Reader replaces its books
// snapshot after edits. Never carry an index into another trip or account.
const indexes=new WeakMap();
export function tripIndex(trip,books){
  const saved=indexes.get(trip);
  if(saved?.books===books)return saved.index;
  const index=shopIndex(books);
  indexes.set(trip,{books,index});
  return index;
}
const fold=s=>String(s||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
function work(b){
  return fold(b.title)&&fold(b.author)?JSON.stringify([fold(b.title),fold(b.author)]):"";
}
function group(map,key,row){
  if(!key)return;
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(row);
}
export function shopIndex(books){
  const codes=new Map(),works=new Map(),ids=new Map();
  for(const b of books){
    if(!b||b.sourceId||b.demo)continue;
    ids.set(b.id,b);
    group(codes,isbnKey(b.isbn),b);
    group(works,work(b),b);
  }
  return {codes,works,ids};
}
export function checkEdition(index,book){
  const code=isbnKey(book.isbn);
  const exact=index.codes.get(code)||[];
  const related=(index.works.get(work(book))||[]).filter(b=>!exact.includes(b));
  return {exact,related,owned:exact.filter(ownsCopy),wish:exact.find(b=>b.wishlist&&!ownsCopy(b)&&!b.borrowed)};
}
export function seriesGaps(index,settings,book){
  return seriesState(settings).filter(s=>setKind(s)==="series").flatMap(s=>{
    const missing=[],members=s.members.filter(Boolean);
    let match=false;
    for(const m of members){
      const b=index.ids.get(m.bookId),key=isbnKey(m.isbn)||isbnKey(b?.isbn);
      if(book&&((key&&key===book.isbn)||(work(book)&&[work(m),work(b||{})].includes(work(book)))))match=true;
      if(!(b&&ownsCopy(b))&&!index.codes.get(key)?.some(ownsCopy))missing.push(m.title||b?.title||key||"Untitled volume");
    }
    return (book?match:missing.length)?[{id:s.id,name:s.name,missing,listed:members.length}]:[];
  });
}
// Whitelist display fields. Never copy a previous owner's notes, links, ID,
// photos, pricing, reading status, permissions or loan data into a new copy.
export function edition(isbn,b={}){
  const out={isbn};
  for(const k of ["title","author","format","publisher","language","published"])
    if(typeof b[k]==="string"&&b[k].trim())out[k]=b[k].trim().slice(0,400);
  return out;
}
export function recordScan(trip,value,index){
  const key=isbnKey(value);
  if(!key)return null;
  let item=trip.items.get(key);
  if(!item){
    if(trip.items.size>=250)return null;
    const local=index.codes.get(key)?.[0];
    item={book:edition(key,local),price:""};
  }
  trip.items.delete(key);
  trip.items.set(key,item);
  return item;
}
export function settle(trip,key,draft){
  if(key&&trip?.cart.has(key)&&ownsCopy(draft)&&!draft.wishlist&&isbnKey(draft.isbn)===key){
    trip.cart.delete(key);
    trip.skipped.delete(key);
    const entry=trip.items.get(key);
    if(entry)entry.purchased=true;
    trip.purchases++;
    const paid=cents(String(draft.price??""));
    if(paid===null)trip.unpriced++;
    else trip.spent+=paid;
  }
}
