// Pure, bounded local calculations. No service calls or document listeners.
export const searchCacheIdentity = value => typeof value === "string" ? value.trim().replace(/\s+/g," ").normalize("NFC").toLowerCase() : value;
const norm = value => searchCacheIdentity(String(value||""));
export function editionGroups(rows){
  const groups=[],byWork=new Map();
  for(const book of rows){
    const title=norm(book.title),author=norm(book.author);
    // Keep ambiguous or different named works apart; preserve each edition.
    const key=title&&author?JSON.stringify([title,author]):null;
    let group=key&&byWork.get(key);
    if(!group){group={key:key||"row:"+groups.length,books:[]};groups.push(group);if(key)byWork.set(key,group)}
    group.books.push(book);
  }
  return groups;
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
