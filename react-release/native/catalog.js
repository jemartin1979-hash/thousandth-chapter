import {approvedCoverData} from "./catalogCoverWire";
import {validISBN,normISBN,cleanISBN,quarterRating} from '../port/core'
import {known} from './rules'
import {today} from './model'
const SEARCH_FETCH_SIZE=20
const ttcCatalogFields=['title','author','isbn','asin','genre','format','publisher','published','pages','narrator','durationMinutes','series','boxedSet','volume','language','edition','cover'];
function catalogFieldPresent(value){return value!==undefined&&value!==null&&String(value).trim()!==''&&value!==0}
function catalogCoverFromProvider(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&((u.hostname==='covers.openlibrary.org'&&/^\/b\/(?:id|isbn|olid)\//.test(u.pathname))||(['books.google.com','books.googleusercontent.com'].includes(u.hostname)&&u.pathname==='/books/content'))?u.href:''}catch{return ''}
}
export {ttcCatalogFields,catalogFieldPresent,catalogCoverFromProvider,cleanSearchText}
function googleFeedBook(entry) {
  const values = key => (entry['dc$' + key] || []).map(field => String(field.$t || '').trim()).filter(Boolean);
  const identifiers = values('identifier');
  const isbns = identifiers.filter(value => /^ISBN:/i.test(value))
    .map(value => cleanISBN(value.slice(5))).filter(validISBN);
  const volumeId = identifiers.find(value => /^[A-Za-z0-9_-]{12}$/.test(value)) || '';
  const image = (entry.link || []).find(link => link.rel === 'http://schemas.google.com/books/2008/thumbnail');
  const pageCount = values('format').map(value => value.match(/^(\d+) pages?$/i)).find(Boolean);
  const language = values('language')[0];
  return {
    title: values('title')[0] || entry.title?.$t || '',
    author: values('creator').join(', '),
    isbn: isbns.find(value => value.length === 13) || isbns[0] || '',
    googleVolumeId: volumeId,
    publisher: values('publisher').join(', '),
    published: values('date')[0] || '',
    pages: Number(pageCount?.[1]) || '',
    genre: values('subject').join(', '),
    description: values('description').join(' '),
    language: language === 'en' ? 'English' : language || '',
    cover: (image?.href || '').replace(/^http:/i, 'https:')
  };
}
async function supplementalBookSearch(search, offset, request) {
  const phrase = value => '"' + value.replace(/"/g, ' ').trim() + '"';
  let query;
  if (search.isbn) query = 'isbn:' + search.isbn;
  else if (search.title || search.author) {
    query = [search.title && 'intitle:' + phrase(search.title), search.author && 'inauthor:' + phrase(search.author)]
      .filter(Boolean).join(' ');
  } else query = search.q;
  const {feed} = await request("https://books.google.com/books/feeds/volumes?alt=json&q="+encodeURIComponent(query)+"&start-index="+(offset+1)+"&max-results="+SEARCH_FETCH_SIZE);
  if (!feed || !feed['openSearch$totalResults']) throw Error('Google Books catalog feed unavailable');
  const entries = feed.entry || [];
  const total = Number(feed['openSearch$totalResults'].$t);
  return {rows: entries.map(googleFeedBook), count: entries.length, total: Number.isFinite(total) ? total : null};
}
async function crossrefEdition(isbn,request){
 // ISBN lookups also return journal content and individual book chapters.
 // Accept only whole books carrying the exact edition identifier.
 const types=['book','monograph','edited-book','reference-book'];
 const filter='isbn:'+isbn+types.map(type=>',type:'+type).join('');
 const data=await request('https://api.crossref.org/works?filter='+filter+'&rows=5&select=title,author,ISBN,publisher,published,type');
 if(!Array.isArray(data?.message?.items))throw Error('Crossref unavailable');
 const rows=[];
 for(const item of data.message.items){
  if(!types.includes(item.type)||!item.ISBN?.some(id=>normISBN(id)===isbn))continue;
  const title=item.title?.[0],author=(item.author||[]).map(a=>a.name||[a.given,a.family].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  if(!title||!author)continue;
  rows.push({isbn,title,author,publisher:item.publisher||'',published:String(item.published?.['date-parts']?.[0]?.[0]||''),referenceSource:'Crossref'});
  break;
 }
 return {rows,count:rows.length,total:rows.length};
}
export {crossrefEdition,supplementalBookSearch}
const catalogImageChoices=new WeakMap(),catalogCoverJobs=new WeakMap(),catalogChecked=new WeakMap();
function imageChoices(book){return catalogImageChoices.get(book)||[book.cover].filter(Boolean)}
export {imageChoices, catalogImageChoices}
function cleanSearchText(s){return String(s||'').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function mergeSearchBooks(results,rows){
 for(const b of rows){
  if(!b.title)continue;
  const match=results.find(x=>{
   if(x.isbn&&b.isbn){
    if(normISBN(x.isbn)!==normISBN(b.isbn))return false;
    if(x.catalogCoverApproved===true||b.catalogCoverApproved===true)return cleanSearchText(x.title)===cleanSearchText(b.title)&&cleanSearchText(x.author)===cleanSearchText(b.author);
    return true;
   }
   if(x.asin&&b.asin)return String(x.asin).toUpperCase()===String(b.asin).toUpperCase();
   if(x.googleVolumeId&&b.googleVolumeId)return x.googleVolumeId===b.googleVolumeId;
   if(x.editionKey&&b.editionKey)return x.editionKey===b.editionKey;
   // A shared work is not proof that distinct editions are the same.
   if(x.workKey&&b.workKey&&!x.isbn&&!b.isbn&&!x.editionKey&&!b.editionKey){
    return x.workKey===b.workKey&&["asin","googleVolumeId","format","edition","publisher","language","published","pages"].every(k=>String(x[k]||"")===String(b[k]||""));
   }
   if(x.isbn||b.isbn||x.asin||b.asin||x.editionKey||b.editionKey||x.googleVolumeId||b.googleVolumeId||x.workKey||b.workKey)return false;
   return cleanSearchText(x.title)===cleanSearchText(b.title)&&cleanSearchText(x.author)===cleanSearchText(b.author)
    &&["format","edition","publisher","language","published","pages"].every(k=>String(x[k]||"")===String(b[k]||""));
  });
  if(match){
   if(b.cover)catalogImageChoices.set(match,[...new Set([...imageChoices(match),...imageChoices(b)])]);
   if(b.catalogCoverApproved===true&&approvedCoverData(b.cover)){
    match.cover=b.cover;match.catalogCoverApproved=true;
   }
   // A verified TTC record may arrive after an external provider during
   // progressive search. Upgrade its facts in place, keeping the visible
   // row, external edition identity and a previously verified cover.
   if(b.catalogStatus==="verified"&&match.catalogStatus!=="verified"){
    for(const k of [...ttcCatalogFields,"matchingLinks","catalogStatus","referenceSource"])
     if(k!=="cover"&&catalogFieldPresent(b[k]))match[k]=b[k];
    if(b.cover&&!match.cover)match.cover=b.cover;
   }
   for(const k in b)if(k!=="catalogCoverApproved"&&!match[k])match[k]=b[k];
  }else results.push(b);
 }
}
function largerCatalogCover(value) {
 const safe=catalogCoverURL(value);
 if (!safe) return '';
 const url=new URL(safe);
 if (url.hostname==='covers.openlibrary.org') url.pathname=url.pathname.replace(/-[SM]\.jpg$/i,'-L.jpg');
 if (url.hostname==='books.google.com' && url.pathname==='/books/content' && url.searchParams.get('img')==='1') {
  // Google's zoom selects an asset. Keeping the thumbnail asset and asking for
  // its original width also works when the large-zoom asset is a placeholder.
  if (url.searchParams.get('zoom')==='5') url.searchParams.set('zoom','1');
  url.searchParams.set('w','1000');
 }
 return url.href;
}
function catalogCoverFrame(pixels,width,height) {
 const ink=(x,y)=>{
  const i=4*(y*width+x);
  return pixels[i+3]>12 && Math.min(pixels[i],pixels[i+1],pixels[i+2])<248;
 };
 function margin(vertical,reverse) {
  const across=vertical?height:width, depth=vertical?width:height;
  const limit=Math.floor(depth*.22);
  for (let d=0;d<=limit;d++) {
   let marks=0;
   const at=reverse?depth-1-d:d;
   for (let p=0;p<across;p++) if (vertical?ink(at,p):ink(p,at)) marks++;
   if (marks) return d>=3 && marks>=across*.33 ? d-1 : 0;
  }
  return 0;
 }
 const x=margin(true,false), y=margin(false,false);
 const right=margin(true,true), bottom=margin(false,true);
 if (!(x || y || right || bottom)) return null;
 return {x,y,w:width-x-right,h:height-y-bottom,width,height};
}
function publisherCoverPlaceholder(pixels,w,h){
 const pattern='111111111111111000000111110000000011100000000001100000000001100111111001100122221001101112111101101222223201100121110001100132221001100000000001100000000001110000000011111000000111211111111111';
 let error=0;
 for(let y=0;y<16;y++)for(let x=0;x<12;x++){
  let darkness=0,n=0;
  for(let j=Math.floor(y*h/16);j<Math.floor((y+1)*h/16);j++)for(let i=Math.floor(x*w/12);i<Math.floor((x+1)*w/12);i++){
   const k=4*(j*w+i);
   darkness+=255-Math.min(pixels[k],pixels[k+1],pixels[k+2]);n++;
  }
  error+=Math.abs(darkness/n-17*Number(pattern[y*12+x]));
 }
 return error/192<8;
}
import {detectCoverQuad,validQuad} from '../port/camera/geometry'
function catalogPerspectiveQuad(pixels,w,h){
 // Only attempt rectification when the exterior is predominantly white, an
 // actual quadrilateral was detected, and it has meaningful padding/skew.
 const q=detectCoverQuad(pixels,w,h);if(!q.detected||!validQuad(q.points))return null;
 let white=0,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(x>=w*.07&&x<w*.93&&y>=h*.07&&y<h*.93)continue;const i=(y*w+x)*4;count++;if(pixels[i+3]<12||Math.min(pixels[i],pixels[i+1],pixels[i+2])>=245)white++}if(white/count<.92)return null;
 const [a,b,c,d]=q.points,area=Math.abs(q.points.reduce((s,p,i)=>s+p.x*q.points[(i+1)%4].y-p.y*q.points[(i+1)%4].x,0))/2;
 if(area<.20||area>.88||Math.max(Math.abs(a.y-b.y),Math.abs(c.y-d.y),Math.abs(a.x-d.x),Math.abs(b.x-c.x))<.035)return null;
 return q.points;
}
export {catalogPerspectiveQuad}
function googleCoverPlaceholder(data,w,h) {
 if (Math.abs(w/h-.767)>.012) return false;
 const pattern=['000000000000','000000000000','000000000000','001110000000',
  '004586866400','001222473100','000000010000','000046550000','000024430000',
  '000000000000','044364547460','074466565460','000000000000','000000000000',
  '000000000000','000000000000'].join('');
 let error=0;
 for (let row=0;row<16;row++) for (let col=0;col<12;col++) {
  let sum=0,n=0;
  for (let y=Math.floor(row*h/16);y<Math.floor((row+1)*h/16);y++) {
   for (let x=Math.floor(col*w/12);x<Math.floor((col+1)*w/12);x++) {
    const i=4*(y*w+x);
    sum+=255-Math.min(data[i],data[i+1],data[i+2]);n++;
   }
  }
  error+=Math.abs(sum/(n||1)-4*Number(pattern[row*12+col]));
 }
 return error/192<2;
}
export {largerCatalogCover,catalogCoverFrame,publisherCoverPlaceholder,googleCoverPlaceholder}
// Relax only leading title articles. Do not rewrite stored bibliographic
// titles, authors or ISBNs, and do not use article-stripping for deduplication.
export function withoutTitleArticle(value){
 const raw=String(value||"").trim(),stripped=raw.replace(/^(?:the|an|a)\s+/i,"").trim();
 return cleanSearchText(stripped).length>=3?stripped:raw;
}
// Treat initials as one word. Each requested word can earn credit only once.
export function autoWords(value){
 return cleanSearchText(String(value||"").replace(/[’']/g,""))
   .replace(/\b([a-z]) ([a-z])\b/g,"$1$2").split(" ").filter(Boolean);
}
export function autoRanker(query){
 const words=[...new Set(autoWords(query))];
 return book=>{
   const have=new Set([...autoWords(book.title),...autoWords(book.author)]);
   const count=words.filter(word=>have.has(word)).length;
   return count?3*(words.length-count)/words.length:4;
 };
}
// An unqualified query may be a whole title, an author, or both.
// Use a bounded leading prefix for the existing catalog AUTO index request,
// never assume a particular title/name boundary for the displayed results.
export function autoCatalogPrefix(value){
 const q=String(value||"").trim(),words=q.split(/\s+/);
 if(words.length<3)return q;
 const minimum=/^(the|a|an)$/i.test(words[0])?2:1;
 const prefix=words.slice(0,Math.max(minimum,words.length-2)).join(" ");
 return cleanSearchText(prefix).length>=3?prefix:q;
}
// Open Library accepts a Solr q expression. Keep one existing provider
// request, including the full title/name and plausible field combinations.
// Only normalized word characters enter quoted clauses; stay within the
// existing callable's 400-character query limit.
export function autoProviderQuery(value){
 const q=String(value||"").trim(),words=cleanSearchText(q).split(" ").filter(Boolean);
 if(words.length<3)return q;
 const all=words.join(" "),clauses=[`(${all})`,`title:"${all}"`,`author:"${all}"`];
 for(let n=1;n<=Math.min(3,words.length-1);n++){
  clauses.push(`(title:"${words.slice(0,-n).join(" ")}" AND author:"${words.slice(-n).join(" ")}")`);
 }
 const query=clauses.join(" OR ");
 return query.length<=400?query:q;
}
// Drop weak word matches at the common text-provider boundary. Keep strong
// partial matches for discovery; never use a title/author guess to assign
// language or interfere with exact identifier/edition lookup.
export function textRelevance(q,mode="auto",by=""){
 const parts=searchTerms(q,mode,by);
 const significant=value=>{
  const all=[...new Set(autoWords(value))];
  const meaningful=all.filter(w=>!["the","a","an","and","or","of","by","in","on","to","for","with","at","from","is"].includes(w));
  return meaningful.length?meaningful:all;
 };
 const enough=(wanted,actual,strict=false)=>{
  if(!wanted.length)return false;
  const have=new Set(actual);
  return wanted.filter(w=>have.has(w)).length>=Math.ceil(wanted.length*(strict?1:.75));
 };
 const title=significant(parts.title||q),author=[...new Set(autoWords(parts.author||q))],all=significant(q);
 return book=>{
  const t=autoWords(book?.title),a=autoWords(book?.author);
  if(mode==="author")return enough(author,a,true);
  if(mode==="title")return enough(title,t);
  if(mode==="title-author"||parts.title&&parts.author)return enough(title,t)&&enough(author,a,true);
  return enough(all,[...t,...a]);
 };
}
// Rank only text results. Keep exact ISBN, ASIN and link lookups unchanged.
export function resultRanker(q,mode="auto",by=""){
 if(!q||!["auto","title","author","title-author"].includes(mode)||
    mode==="auto"&&(searchIdentifier(q.trim(),mode)||/^[0-9Xx -]+$/.test(q)&&validISBN(cleanISBN(q))))return null;
 const parts=searchTerms(q,mode,by);
 const words=x=>autoWords(x).join(" ");
 const title=words(withoutTitleArticle(parts.title||q)),writer=words(parts.author);
 const match=autoRanker(parts.title&&parts.author?parts.title+" "+parts.author:q);
 const complete=(value,expected)=>expected&&expected.split(" ").every(w=>value.split(" ").includes(w));
 return book=>{
  const t=words(withoutTitleArticle(book.title)),a=words(book.author);
  const authorOK=complete(a,writer);
  if(mode==="author")return authorOK?0:2+match({author:a});
  if(mode==="title")return t===title?0:complete(t,title)?1:2+match({title:t});
  if(parts.author){
   if(t===title&&authorOK)return 0;
   if(complete(t,title)&&authorOK)return 1;
   return 2+match(book);
  }
  if(t===title||a===words(q)||words(q)===words(book.title)+" "+a||words(q)===a+" "+words(book.title))return 0;
  const score=match(book);
  return score===0?1:2+score;
 };
}
function searchRank(book,s){
 if(s.autoRank)return s.autoRank(book);
 const query=cleanSearchText(s.q),author=cleanSearchText(book.author),wantAuthor=cleanSearchText(s.author);
 const wantTitle=cleanSearchText(s.title||s.q),title=cleanSearchText(book.title);
 const core=cleanSearchText(String(book.title||'').split(/[:(]/,1)[0]);
 const sameTitle=(a,b)=>a===b||!!a&&!!b&&cleanSearchText(withoutTitleArticle(a))===cleanSearchText(withoutTitleArticle(b));
 const titleMatch=sameTitle(title,wantTitle)||sameTitle(core,wantTitle);
 const authorMatch=!!wantAuthor&&((' '+author+' ').includes(' '+wantAuthor+' ')||
   wantAuthor.split(' ').every(word=>author.split(' ').includes(word)));
 if(s.mode==='author')return authorMatch?0:4;
 if(s.mode==='auto'&&(title===query||core===query||author===query))return 0;
 if(s.title&&wantAuthor)return titleMatch&&authorMatch?0:titleMatch?2:authorMatch?3:4;
 if(titleMatch||query===author||[title,core].some(t=>t&&author&&(query===t+' '+author||query===author+' '+t)))return 0;
 if(title.startsWith(wantTitle+' ')||title.includes(' '+wantTitle+' '))return 2;
 const terms=query.split(' '),metadata=new Set((title+' '+author).split(' '));
 return terms.every(term=>metadata.has(term))?3:4;
}
// For author lookups, show different titles before additional editions
// of the same title at the same relevance rank. No edition is removed.
function sortSearchRows(rows,s){
 const ranks=new Map(rows.map(b=>[b,searchRank(b,s)]));
 const rank=b=>ranks.get(b);
 const ordered=rows.sort((a,b)=>rank(a)-rank(b)||Number(!a.referenceSource?.startsWith("TTC Catalog"))-Number(!b.referenceSource?.startsWith("TTC Catalog")));
 const authorSearch=s.mode==="author"||(s.mode==="auto"&&!s.title&&!s.author&&
   ordered.some(b=>cleanSearchText(b.author)===cleanSearchText(s.q)));
 if(!authorSearch)return ordered;
 const result=[];
 for(const level of [...new Set(ordered.map(rank))]){
   const seen=new Set(),duplicates=[];
   for(const b of ordered.filter(row=>rank(row)===level)){
     const title=cleanSearchText(b.title)+"|"+cleanSearchText(b.author);
     if(seen.has(title))duplicates.push(b);else{seen.add(title);result.push(b);}
   }
   result.push(...duplicates);
 }
 return result;
}
export {mergeSearchBooks,searchRank,sortSearchRows}
function catalogCoverURL(value) {
 try {
  const url=new URL(value);
  if (url.protocol==='http:') url.protocol='https:';
  return url.protocol==='https:' && !url.username && !url.password ? url.href : '';
 } catch { return ''; }
}

function bestGoogleCover(links={}) {
 for (const key of ['extraLarge','large','medium','small','thumbnail','smallThumbnail']) {
  const url=catalogCoverURL(links?.[key]);
  if (url) return url;
 }
 return '';
}
function googleBook(x){const v=x.volumeInfo||{};return {title:v.title||'',author:(v.authors||[]).join(', '),isbn:v.industryIdentifiers?.find(i=>i.type==='ISBN_13')?.identifier||v.industryIdentifiers?.find(i=>i.type==='ISBN_10')?.identifier||'',publisher:v.publisher||'',published:v.publishedDate||'',pages:v.pageCount||'',series:v.seriesInfo?.bookSeries?.[0]?.seriesName||'',volume:v.seriesInfo?.bookDisplayNumber||'',genre:(v.categories||[]).join(', '),description:v.description||'',googleVolumeId:x.id||'',cover:bestGoogleCover(v.imageLinks),language:v.language==='en'?'English':v.language||'',format:x.saleInfo?.isEbook?'eBook':'',retailValue:x.saleInfo?.listPrice?.currencyCode==='USD'&&known(x.saleInfo.listPrice.amount)?String(x.saleInfo.listPrice.amount):'',retailSource:x.saleInfo?.listPrice?.currencyCode==='USD'?'Google Books listed price':'',retailDate:x.saleInfo?.listPrice?.currencyCode==='USD'?today():''}}
function openLibraryBook(v,isbn){if(isbn)return {title:v.title,author:(v.authors||[]).map(a=>a.name).join(', '),isbn,publisher:(v.publishers||[]).map(a=>a.name).join(', '),published:v.publish_date||'',pages:v.number_of_pages||'',series:Array.isArray(v.series)?v.series.map(x=>typeof x==='string'?x:x.name||'').join(', '):typeof v.series==='string'?v.series:'',description:typeof v.notes==='string'?v.notes:'',genre:(v.subjects||[]).slice(0,3).map(a=>a.name).join(', '),cover:catalogCoverURL(v.cover?.large||v.cover?.medium||v.cover?.small)};
 return {title:v.title,author:(v.author_name||[]).join(', '),published:v.first_publish_year||'',genre:(v.subject||[]).slice(0,5).join(', '),language:v.language?.includes('eng')?'English':v.language?.[0]||'',publisher:(v.publisher||[]).length===1?v.publisher[0]:'',cover:v.cover_i?'https://covers.openlibrary.org/b/id/'+v.cover_i+'-M.jpg':'',isbn:'',pages:v.number_of_pages_median||''};
}
function searchIdentifier(input,mode) {
 if(mode!=='auto'&&mode!=='asin')return null;
 input=input.replace(/^asin\s*:\s*(?=B\d[A-Z0-9]{8}$)/i,"");
 if(/^(?:https?:\/\/|www\.|(?:goodreads\.com|amazon\.[a-z.]+)\/)/i.test(input)){
  let url;
  try{url=new URL(/^https?:/i.test(input)?input:'https://'+input)}catch{return {invalidLink:true}}
  if(url.username||url.password||url.port)return {invalidLink:true};
  const host=url.hostname.toLowerCase().replace(/^(?:www|m|smile)\./,'');
  if(host==='goodreads.com'){
   const match=url.pathname.match(/^\/book\/show\/(\d{1,16})(?:[.-][^/]*)?\/?$/i);
   if(match)return {field:'goodreads',value:match[1]};
  }
  if(/^amazon\.(?:com|ca|co\.uk|com\.au|de|fr|it|es|co\.jp|co\.in|in|com\.br|com\.mx|nl|se|pl|sg|ae|sa|ie|be|com\.be|co\.za|com\.tr)$/i.test(host)){
   const match=url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i);
   if(match)return {field:'amazon',value:match[1].toUpperCase()};
  }
  return {invalidLink:true};
 }
 if(mode==='asin' ? /^[a-z0-9]{10}$/i.test(input) : /^B\d[A-Z0-9]{8}$/i.test(input))return {field:'amazon',value:input.toUpperCase()};
 return null;
}
function verifiedEdition(details,id,expectedKey,work){
 if(!details||details.key!==expectedKey||typeof details.title!=='string'||!details.title.trim())return null;
 const ids=details.identifiers?.[id.field];
 if(!Array.isArray(ids)||!ids.some(v=>typeof v==='string'&&v.trim().toUpperCase()===id.value))return null;
 const names=value=>(Array.isArray(value)?value:[]).map(v=>typeof v==='string'?v:v?.name||'').filter(v=>typeof v==='string'&&v).join(', ');
 // Many Open Library editions name an author only through a linked work.
 const linkedWork=work&&Array.isArray(details.works)&&details.works.some(w=>w.key===work.key)?work:null;
 const author=names(details.authors)||names(linkedWork?.author_name);
 const isbn=[...(Array.isArray(details.isbn_13)?details.isbn_13:[]),...(Array.isArray(details.isbn_10)?details.isbn_10:[])].find(v=>typeof v==='string'&&/^[\dX\s-]+$/i.test(v)&&validISBN(cleanISBN(v)));
 const language=details.languages?.[0]?.key?.split('/').pop()||'';
 const format=String(details.physical_format||'').toLowerCase();
 const formats={'hardcover':'Hardcover','hardback':'Hardcover','paperback':'Paperback','mass market paperback':'Mass market paperback'};
 const cover=details.covers?.find?.(v=>Number.isSafeInteger(v)&&v>0);
 const asin=details.identifiers.amazon?.find?.(v=>typeof v==='string'&&/^[a-z0-9]{10}$/i.test(v));
 const book={title:details.title,author,isbn:isbn?cleanISBN(isbn):'',
  asin:id.field==='amazon'?id.value:asin?.toUpperCase()||'',publisher:names(details.publishers),published:details.publish_date||'',
  pages:details.number_of_pages||'',series:typeof details.series==='string'?details.series:names(details.series),genre:names(details.subjects?.slice?.(0,5)),
  description:typeof details.description==='string'?details.description:details.description?.value||'',
  language:language==='eng'?'English':language,format:formats[format]||(/kindle/.test(format)?'Kindle eBook':/audio/.test(format)?'Audiobook':/ebook|e-book|electronic resource/.test(format)?'eBook':''),
  cover:cover?'https://covers.openlibrary.org/b/id/'+cover+'-M.jpg':'',editionKey:expectedKey};
 if(id.field==='amazon'&&book.format){
  book.asinEdition={key:expectedKey,asin:book.asin,title:book.title,author:book.author,format:book.format};
 }
 return book;
}
async function fetchIdentifierEditions(identifier,offset,request=fetchJSON){
 // Search finds works. The matching edition subquery identifies the edition records to verify.
 const query='id_'+identifier.field+':"'+identifier.value+'"';
 const search=await request('https://openlibrary.org/search.json?fields=key,author_name,editions,editions.key&limit='+SEARCH_FETCH_SIZE+'&offset='+offset+'&q='+encodeURIComponent(query));
 const hits=search.docs||[],total=Number.isFinite(search.numFound)?search.numFound:Number.isFinite(search.num_found)?search.num_found:null;
 const candidates=new Map();
 for(const hit of hits)for(const edition of hit.editions?.docs||[]){
  if(typeof edition.key==='string'&&/^\/books\/OL\d+M$/.test(edition.key))candidates.set(edition.key,hit);
 }
 const editionKeys=[...candidates.keys()];
 const rows=[];
 if(editionKeys.length){
  // The Books API accepts multiple edition IDs in a single request and resolves author names.
  const bibkeys=editionKeys.map(key=>'OLID:'+key.slice(7));
  const books=await request('https://openlibrary.org/api/books?jscmd=details&format=json&bibkeys='+encodeURIComponent(bibkeys.join(',')));
  for(let i=0;i<editionKeys.length;i++){
   const book=verifiedEdition(books[bibkeys[i]]?.details,identifier,editionKeys[i],candidates.get(editionKeys[i]));
   if(book)rows.push(book);
  }
 }
 return {rows,count:hits.length,total};
}
function searchTerms(query,mode,authorInput){
 let title=mode==='title'||mode==='title-author'?query:'';
 let author=mode==='author'?query:mode==='title-author'?authorInput:'';
 if(mode==='auto'){
  const cleaned=query.normalize("NFC").replace(/(^|[^\p{L}])['’]|['’](?=$|[^\p{L}])/gu,"$1").replace(/([A-Za-z])\.([A-Za-z])\.(?=[A-Za-z])/g,"$1 $2 ")
    .replace(/[^\p{L}\p{N}'’]+/gu," ").trim();
  const words=cleaned.split(" ");
  const by=words.map(x=>x.toLowerCase()).lastIndexOf("by");
  const pair=i=>/^[a-z]{2}$/i.test(words[i]||"")&&!/^(of|by|at|on|in|is|it|as|an|to|or|my|we|no|me|if|be|go|so|up|us|he|do|am|oh|la|de|en|le|el|un|mr|ms|dr|st|ah|ma|pa|ye|ya|ok)$/i.test(words[i]);
  const single=i=>/^[a-z]$/i.test(words[i]||"");
  const n=words.length;
  const start=single(n-3)&&single(n-2)?n-3:pair(n-2)?n-2:-1;
  const split=by>0&&by<n-1&&!/^(the|a|an|my|your|his|her|our|their)$/i.test(words[by+1])?by:-1;
  if(split<0&&n>=3&&(pair(0)||single(0)&&single(1))&&start<0){
   const end=pair(0)?2:3;
   if(end<n){
    const [a,b]=words.slice(0,end-1).join("").toUpperCase();
    return {title:words.slice(end).join(" "),author:a+"."+b+". "+words[end-1]};
   }
  }
  if(split>0||start>0){
   title=words.slice(0,split>0?split:start).join(" ");
   const names=words.slice(split>0?split+1:start);
   if(start===n-names.length&&start>0){
    const [a,b]=names.slice(0,-1).join("").toUpperCase();
    author=a+"."+b+". "+names.at(-1);
   }else author=names.join(" ");
  }
 }
 return {title,author};
}
function nextStarRating(rating,index){const fill=Math.max(0,Math.min(1,quarterRating(rating)-(index-1)));return index-1+(fill===0?1:Math.max(0,fill-.25))}
// A denied Finna request is not a zero-match response. Pause only this
// endpoint in this process, and let all other providers keep working.
let finnaResumeAt=0;
export function finnaPaused(){return Date.now()<finnaResumeAt}
async function fetchJSON(url,signal){
 await require("./providerPolicy").allowMetadata(url,signal);
 const finna=url.startsWith("https://api.finna.fi/v1/search?");
 if(finna&&finnaPaused())throw Error("Finna temporarily unavailable.");
 const r=await fetch(url,{signal,redirect:"error"});
 if(!r.ok){
  if(finna&&r.status===403)finnaResumeAt=Date.now()+30*60*1000;
  throw Error("Lookup failed");
 }
 return r.json()
}
export {googleBook,openLibraryBook,searchTerms,searchIdentifier,fetchIdentifierEditions,fetchJSON,nextStarRating}

