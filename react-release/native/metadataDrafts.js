// Drafts are scoped by the signed-in reader's repository snapshot. Draft saves
// never update book metadata; applying requires an unchanged base for edited fields.
export const draftFields=["title","author","publisher","published","genre","language","edition"];
const value=v=>Array.isArray(v)?v.join(", "):String(v??"");
export function draftBase(book){return Object.fromEntries(draftFields.map(k=>[k,value(book[k])]));}
export function stageDraft(data,id,base,values){
 const book=data.books.find(b=>b.id===id&&!b.sourceId&&!b.demo);
 if(!book)throw Error("This book is no longer available.");
 const changes=Object.fromEntries(draftFields.map(k=>[k,value(values[k]).trim()]).filter(([k,v])=>v!==value(base[k])));
 if(changes.title==="")throw Error("Enter a title.");
 const drafts=(data.bookMetadataDrafts||[]).filter(d=>d.id!==id);
 if(Object.keys(changes).length)drafts.push({id,base:{...base},changes,at:Date.now()});
 data.bookMetadataDrafts=drafts;
}
export function draftConflicts(book,draft){
 return Object.keys(draft.changes).filter(k=>!draftFields.includes(k)||(value(book[k])!==value(draft.base[k])&&value(book[k])!==value(draft.changes[k])));
}
export function discardDraft(data,id){data.bookMetadataDrafts=(data.bookMetadataDrafts||[]).filter(d=>d.id!==id);}
export function applyDraft(data,id,updateBook){
 const draft=(data.bookMetadataDrafts||[]).find(d=>d.id===id),book=data.books.find(b=>b.id===id&&!b.sourceId&&!b.demo);
 if(!book||!draft)throw Error("This draft is no longer available.");
 const conflicts=draftConflicts(book,draft);
 if(conflicts.length)throw Error("Book changed since the draft was saved: "+conflicts.join(", ")+". Review the latest values before applying.");
 const patch={...draft.changes};
 if(Object.hasOwn(patch,"genre")){patch.genreManual=true;patch.genres=patch.genre.split(",").map(v=>v.trim()).filter(Boolean);}
 updateBook(data,{...book,...patch},book);
 discardDraft(data,id);
}
