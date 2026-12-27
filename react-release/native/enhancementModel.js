// Pure, bounded local calculations. No service calls or document listeners.
export const searchCacheIdentity = value => typeof value === "string" ? value.trim().replace(/\s+/g," ").normalize("NFC").toLowerCase() : value;
const norm = value => searchCacheIdentity(String(value||""));
export function editionFormat(book){
  const raw=String(book.format||"").trim(), f=norm(raw).replace(/[ -]/g,"");
  if(/^(hardback|hardcover|cloth|casebound)$/.test(f))return "Hardcover";
  if(/^(paperback|tradepaperback|massmarketpaperback|softcover|softback)$/.test(f))return "Paperback";
  if(/^(kindle(ebook)?|ebook|epub|digitalbook)$/.test(f))return "eBook";
  if(/^(audio(book|cd)?|audible)$/.test(f))return "Audiobook";
  return raw||"Format unknown";
}
function workIdentity(book){
  const clean=value=>norm(value).replace(/[’‘]/g,"'").replace(/[–—]/g,"-");
  const title=clean(book.title).replace(/\s*[([](?:paperback|hardback|hardcover|e-?book|audiobook|kindle edition)[)\]]$/i,"").trim();
  let author=clean(book.author);
  if(!title||!author||/^(unknown( author)?|anonymous|various|n\/a)$/.test(author))return null;
  // Convert catalog-style surname, given names without sorting coauthors.
  const parts=author.split(/,\s*/);
  if(parts.length===2 && !parts[0].includes(" ") && parts[1] && !/^(jr|sr|ii|iii)\.?$/.test(parts[1]))
    author=parts[1]+" "+parts[0];
  author=author.replace(/\./g," ").replace(/\s+/g," ").trim()
    .replace(/^(?:[a-z] ){2,}/,m=>m.replace(/ /g,"")+" ");
  return author?JSON.stringify([title,author]):null;
}
export function editionGroups(rows){
  const groups=[],byWork=new Map();
  for(const book of rows){
    const key=workIdentity(book);
    let group=key&&byWork.get(key);
    if(!group){group={key:key||"row:"+groups.length,books:[]};groups.push(group);if(key)byWork.set(key,group)}
    group.books.push(book);
  }
  return groups;
}
// The first edition drives the collapsed row and its Select action. Rank
// copies of the group arrays only, never reassign art to a different edition.
export function rankedEditionGroups(rows,rank,pinned=[],allowed=()=>true){
 const groups=editionGroups(rows);
 if(!rank)return groups;
 const scores=new Map(rows.map(book=>{
   const format=editionFormat(book);
   const print=["Paperback","Hardcover"].includes(format);
   const digital=["Audiobook","eBook"].includes(format);
   const lookup=!!(book.editionKey||book.isbn);
   return [book,[rank(book),book.cover&&allowed(book.cover)?0:1,print?0:lookup&&!digital?1:lookup?2:digital?4:3,
     book.referenceSource?.startsWith("TTC Catalog")?0:1,book.editionKey?0:1]];
 }));
 function compare(a,b){
   const left=scores.get(a),right=scores.get(b);
   for(let i=0;i<left.length;i++)if(left[i]!==right[i])return left[i]-right[i];
   return 0;
 }
 for(const g of groups)g.books.sort(compare);
 const fixed=new Map(pinned.map((k,i)=>[k,i]));
 return groups.sort((a,b)=>(fixed.get(a.key)??pinned.length)-(fixed.get(b.key)??pinned.length)||compare(a.books[0],b.books[0]));
}
export function fullDate(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return "";
  const parsed=new Date(value+"T12:00:00Z");
  return Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===value?value:"";
}
export function upcomingReleases(books,day){
  return books.filter(b=>!b.sourceId&&b.wishlist===true&&fullDate(b.published)&&b.published>=day)
    .sort((a,b)=>a.published.localeCompare(b.published)||String(a.title).localeCompare(String(b.title)));
}
export function nearReleases(books,day){
  const end=new Date(day+"T12:00:00Z");end.setUTCDate(end.getUTCDate()+7);
  return fullDate(day)?upcomingReleases(books,day).filter(b=>b.published<=end.toISOString().slice(0,10)):[];
}
const unique = values => new Set(values.filter(Boolean)).size;
const genreNames=(book,genres)=>genres(book).filter(g=>typeof g==="string"&&g.trim()&&norm(g)!=="uncategorized");
const nonnegative=x=>Number.isFinite(Number(x))&&Number(x)>0?Number(x):0;
export function recap(rows,genres,media){
  const counts=new Map(),writers=new Map();
  let pages=0,minutes=0;
  for(const {book} of rows){
    if(!book)continue;
    if(media(book)==="audio")minutes+=nonnegative(book.durationMinutes);else pages+=nonnegative(book.pages);
    if(book.author)writers.set(book.author,(writers.get(book.author)||0)+1);
    for(const g of new Set(genreNames(book,genres)))counts.set(g,(counts.get(g)||0)+1);
  }
  const top=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]?.[0]||"";
  return {completed:rows.length,pages,minutes,author:top(writers),genre:top(counts)};
}
export const challengeKinds=["Genres","Authors","Decade","Owned Books","Series"];
export function challengeProgress(rows,books,settings,genreLabels,decade){
  const finished=rows.map(r=>r.book).filter(Boolean);
  const finishedIds=new Set(finished.map(b=>b.id).filter(Boolean));
  const library=new Map(books.map(b=>[b.id,b]));
  const uniqueFinished=[...new Map(finished.filter(b=>b.id).map(b=>[b.id,b])).values()];
  const series=(settings.seriesSets||[]).filter(s=>s.kind==="series"&&s.contentsConfirmed===true&&s.members?.length>0&&s.members.every(m=>m.bookId&&finishedIds.has(m.bookId)));
  return {
    Genres:unique(finished.flatMap(b=>genreNames(b,genreLabels)).map(norm)),
    Authors:unique(finished.map(b=>norm(b.author))),
    Decade:uniqueFinished.filter(b=>{const year=Number(String(b.published||library.get(b.id)?.published||"").match(/^\d{4}(?=$|-)/)?.[0]);return year>=decade&&year<decade+10}).length,
    "Owned Books":uniqueFinished.filter(b=>{const current=library.get(b.id);return current?.owned===true&&!current.borrowed}).length,
    Series:series.length
  };
}
export function issueMessage(type,context,details,description,device=""){
  return ["Issue: "+type,"Page: "+String(context.page||"Unknown").slice(0,100),
    device&&"Device / OS: "+String(device).slice(0,120),
    details&&"Book / search details (provided by user): "+String(details).trim().slice(0,450),
    String(description).trim().slice(0,2150)].filter(Boolean).join("\n");
}
export function preferencePatch(prior,patch){
  const next={...prior,...patch};
  return JSON.stringify(prior)===JSON.stringify(next)?prior:next;
}
