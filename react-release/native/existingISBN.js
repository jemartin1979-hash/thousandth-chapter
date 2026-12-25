import {cleanISBN,validISBN,normISBN} from "../port/core";

export function exactISBN(value){
 const text=String(value??"").trim();
 return /^[0-9Xx\s-]+$/.test(text)&&validISBN(cleanISBN(text))?normISBN(text):"";
}
export function existingISBNBooks(books,value){
 const isbn=exactISBN(value);
 if(!isbn)return [];
 return (Array.isArray(books)?books:[]).filter(b=>b?.id&&!b.sourceId&&!b.noISBN&&exactISBN(b.isbn)===isbn);
}
export const memberFields=["owned","tbr","wishlist","bookClub"];
export const memberLabels={owned:"Owned",tbr:"TBR",wishlist:"Wishlist",bookClub:"Book Club"};
export function customGroups(data){
 return (Array.isArray(data?.settings?.customCollections)?data.settings.customCollections:[])
  .filter(c=>typeof c?.id==="string"&&typeof c.name==="string"&&Array.isArray(c.bookIds));
}
export function memberships(data,book){
 return {...Object.fromEntries(memberFields.map(k=>[k,book?.[k]===true])),
  borrowed:book?.borrowed===true,custom:customGroups(data).filter(c=>c.bookIds.includes(book?.id)).map(c=>c.id).sort()};
}
export function changeMembership(state,key,value){
 if(!memberFields.includes(key)||typeof value!=="boolean")return state;
 if(key==="owned"&&value&&state.borrowed)return state;
 return {...state,[key]:value,...(value&&key==="owned"?{wishlist:false}:value&&key==="wishlist"?{owned:false}:null)};
}
export function membershipSummary(data,book){
 const state=memberships(data,book);
 const labels=[...memberFields.filter(k=>state[k]).map(k=>memberLabels[k]),
  ...(state.borrowed?["Borrowed"]:[]),...(book.status==="Reading"?["Currently Reading"]:book.status==="Finished"?["Already Read"]:[]),
  ...customGroups(data).filter(c=>state.custom.includes(c.id)).map(c=>c.name)];
 let message=state.owned?"You already own a copy of this book.":
  state.borrowed?"This book is already in your borrowed collection. You do not own this copy.":
  state.tbr&&state.wishlist?"This book is already in your TBR and Wishlist, but you do not own it.":
  state.tbr?"This book is already in your TBR, but you do not own it.":
  state.wishlist?"This book is already in your Wishlist, but you do not own it.":
  "This book is already in your library, but you do not own it.";
 return {state,labels,message};
}
// Apply only collection changes to the existing record. Never re-create,
// merge, replace or copy title, cover, rating, history, notes or other fields.
export function applyExistingMembership(data,isbn,id,expected,next){
 const book=existingISBNBooks(data.books,isbn).find(b=>b.id===id);
 if(!book)throw Error("This book changed. Search again.");
 const current=memberships(data,book);
 if(JSON.stringify(current)!==JSON.stringify(expected))throw Error("Collections changed. Reopen the book and try again.");
 if(memberFields.some(k=>typeof next?.[k]!=="boolean")||next.borrowed!==current.borrowed||
    next.owned&&(next.wishlist||next.borrowed)||!Array.isArray(next.custom))
   throw Error("Choose compatible collections.");
 const groups=customGroups(data),allowed=new Set(groups.map(c=>c.id));
 if(new Set(next.custom).size!==next.custom.length||next.custom.some(id=>!allowed.has(id)))throw Error("A collection changed. Try again.");
 for(const k of memberFields)if(next[k]!==current[k])book[k]=next[k];
 // A copy that is no longer owned cannot be offered for lending.
 if(current.owned&&!next.owned&&book.lendable)book.lendable=false;
 for(const group of groups){
  const before=current.custom.includes(group.id),after=next.custom.includes(group.id);
  if(before!==after)group.bookIds=after?[...group.bookIds,id]:group.bookIds.filter(x=>x!==id);
 }
 return book;
}
