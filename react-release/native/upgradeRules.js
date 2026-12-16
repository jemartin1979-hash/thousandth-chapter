import {transferFields,equalCanonical} from './planRules'
import {media,validISBN,cleanISBN,normISBN} from '../port/core'
import {applyOwnership,formatSpecificBook,collectionState} from './rules'
import {preferredBookLanguage,cleanSearchText} from './ranking'
const clone=x=>JSON.parse(JSON.stringify(x))
function possibleBookDuplicate(a,b){
 const id=x=>validISBN(cleanISBN(x||''))?normISBN(x):'';
 const ai=id(a.isbn),bi=id(b.isbn),aa=String(a.asin||'').trim().toUpperCase(),ba=String(b.asin||'').trim().toUpperCase();
 if(ai&&bi)return ai===bi;if(aa&&ba)return aa===ba;
 return !!(a.title&&b.title&&a.author&&b.author&&cleanSearchText(a.title)===cleanSearchText(b.title)&&cleanSearchText(a.author)===cleanSearchText(b.author)&&media(a)===media(b));
}
function transferBook(local,remote,keys){
 const next=remote?clone(remote):{id:local.id,added:local.added||new Date().toISOString()};
 for(const key of transferFields){
  if(remote&&!keys.includes(key))continue;
  if(key==='readings'){
   const dates=local.readings?.at(-1),history=remote?.readings||[];
   if(dates||history.length)next.readings=[...history.slice(0,-1),{...history.at(-1),started:dates?.started||'',finished:dates?.finished||''}];
   else next.readings=[];
  }else if(Object.hasOwn(local,key))next[key]=local[key];
  else if(remote)delete next[key];
 }
 return applyOwnership(formatSpecificBook(next),remote);
}
function transferChoices(record,archive,remote){
 const byId=new Map(remote.map(book=>[book.id,book]));
 const edits=new Map((record.localChanges||[]).map(row=>[row.id,row]));
 return record.books.flatMap(book=>{
  const old=byId.get(book.id),edit=edits.get(book.id);
  if(archive&&!edit)return [];
  if(old){
   // An existing ID on an initial upgrade or a retried insert always wins.
   if(!archive||!edit.keys)return [];
   const next=transferBook(book,old,edit.keys);
   if(equalCanonical(old,next))return [];
   return [{next,old,selected:false,label:'Update cloud copy of “'+old.title+'” · '+edit.keys.join(', ')}];
  }
  const match=remote.find(row=>possibleBookDuplicate(row,book));
  return [{next:transferBook(book),old:null,selected:!match&&!edit?.keys,
   label:match?'Add separate copy · Possible match with “'+match.title+'”':edit?.keys?'Add missing cloud copy':'Add to cloud library'}];
 });
}
function transferPreferences(prefs,local,ids){
 const next=clone(prefs);
 if(!next.recommendationLanguage&&local.recommendationLanguage)next.recommendationLanguage=preferredBookLanguage(local);
 // Preserve existing names, collection membership and annual targets.
 for(const c of collectionState(local)){
  const all=next.customCollections||[];
  if(all.length<250&&!all.some(row=>row.id===c.id||row.name.toLowerCase()===c.name.toLowerCase()))
   next.customCollections=[...all,{id:c.id,name:c.name,bookIds:c.bookIds.filter(id=>ids.has(id))}];
 }
 for(const name of local.virtualShelves||[]){
  const names=next.virtualShelves||[];
  if(names.length<250&&!names.includes(name))next.virtualShelves=[...names,name];
 }
 for(const [year,target] of Object.entries(local.goals||{})){
  if(/^\d{4}$/.test(year)&&Number.isInteger(target)&&target>0&&!Object.hasOwn(next.goals||{},year))
   next.goals={...next.goals,[year]:target};
 }
 return next;
}
export {transferChoices,transferPreferences}