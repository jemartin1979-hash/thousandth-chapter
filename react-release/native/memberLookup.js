import {checkedISBN} from "./model";
import {normISBN} from "../port/core";
import {seriesMatches} from "./seriesRules";
import {lookupPage} from "./search";

// Exact ISBN lookup in strict order: personal library, TTC catalog, providers.
// The shared Add lookup's review stage only falls back to providers if TTC
// has no exact matches. No writes or library additions here.
export async function lookupMemberISBN(account,isbn,books,members,signal,lookup=lookupPage){
  if(!checkedISBN(isbn))throw Error("Enter a valid individual ISBN.");
  const code=normISBN(isbn);
  if(signal?.aborted)throw Error("Lookup cancelled.");
  const local=seriesMatches({isbn:code},books).filter(b=>checkedISBN(b.isbn)&&String(b.title||"").trim());
  if(local.length){
    const used=new Set(members.map(m=>m.bookId).filter(Boolean));
    return {source:"library",rows:local.filter(b=>!used.has(b.id)),alreadyLinked:local.every(b=>used.has(b.id))};
  }
  const page=await lookup(account,code,"isbn","",{signal,review:true,expand:true});
  if(signal?.aborted)throw Error("Lookup cancelled.");
  const rows=(page.candidates||page.rows||[]).filter(b=>checkedISBN(b.isbn)&&normISBN(b.isbn)===code&&String(b.title||"").trim());
  return {source:page.candidates?"catalog":"online",rows,failed:!!page.failed?.length};
}
