import {bookGenres} from "./rules";

// Common bibliographic genres and categories, not a closed taxonomy.
export const commonGenres=Object.freeze([
  "Action & Adventure","Art & Photography","Biography & Memoir","Business & Economics",
  "Children’s Fiction","Children’s Nonfiction","Christian Fiction","Classics","Comedy",
  "Comics & Graphic Novels","Contemporary Fiction","Contemporary Romance","Cooking",
  "Cozy Mystery","Crime","Dark Fantasy","Dark Romance","Dystopian","Education",
  "Family Fiction","Fantasy","Fiction","Gothic","Health & Wellness","Historical Fiction",
  "Historical Romance","History","Horror","Humor","Literary Fiction","Manga",
  "Middle Grade","Mystery","Mythology & Folklore","New Adult","Nonfiction",
  "Paranormal Romance","Philosophy","Poetry","Politics & Current Events","Post-Apocalyptic",
  "Psychological Thriller","Reference","Religion & Spirituality","Romance","Romantic Comedy",
  "Romantic Suspense","Romantasy","Science & Nature","Science Fiction","Self-Help",
  "Short Stories","Sports","Suspense","Technology","Thriller","Travel","True Crime",
  "Urban Fantasy","Western","Women’s Fiction","Young Adult",
]);
export const genreKey=value=>String(value??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
export function uniqueGenres(values) {
  const names=new Map();
  for(const value of values||[]){
    const text=String(value??"").trim().replace(/\s+/g," ");
    const key=genreKey(text);
    if(key&&!names.has(key))names.set(key,text);
  }
  return [...names.values()];
}
export const typedGenres=text=>uniqueGenres(String(text??"").split(/[,;|\n]/));
export function genreOptions(books,selected=[]) {
  // Prefer existing selected spelling, then common canonical names, then
  // genres from already-loaded library books. No remote catalog scan.
  const keepUncategorized=selected.some(g=>genreKey(g)==="uncategorized");
  return uniqueGenres([...selected,...commonGenres,...(books||[]).flatMap(bookGenres)])
    .filter(name=>keepUncategorized||genreKey(name)!=="uncategorized")
    .sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:"base"}));
}
export function addGenres(selected,values,options=[]) {
  const existing=new Map(options.map(g=>[genreKey(g),g]));
  const next=uniqueGenres([...selected,...values.map(g=>existing.get(genreKey(g))||g)]);
  if(next.length>30||next.some(g=>g.length>100))
    throw Error("Use up to 30 genres of 100 characters each.");
  return next;
}
export const genrePatch=genres=>({genreManual:true,genre:genres.join(", "),genres:[...genres]});
