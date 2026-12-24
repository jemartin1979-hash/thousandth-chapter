// Derived from candidate-v1.24.3. Regenerate via node native/extract.cjs.
import {media,validISBN,cleanISBN,normISBN} from '../port/core'
import {validASIN} from '../port/asin'
const tabs=[['home','⌂','Home'],['library','▤','Library'],['add','＋','Add'],['goals','☆','Goals'],['more','☰','Manage']],manage=[['account','Notifications & Updates'],['health','Collection Health'],['insurance','Insurance Center'],['profile','Profile'],['appearance','Appearance & Layout'],['sharing','Sharing & Invitations'],['backup','Backup & Data'],['guide','Icons & Badges'],['feedback','Feedback & Support'],['about','About']]
const themes={Classic:['#183b28','#b58b43','#ffffff','#183526','#f3ead6','#fff0d0'],Bohemian:['#783d67','#d88436','#ffffff','#49283c','#fff0df','#ffffff'],Garden:['#416b59','#b36b88','#ffffff','#263e34','#f4f7eb','#ffffff'],Romantasy:['#342544','#9b65bc','#ffffff','#352544','#f1e6f7','#ffffff'],Cottage:['#8c4d45','#c58c45','#ffffff','#472b28','#fff0df','#ffffff'],Rainbow:['#344663','#ce667e','#ffffff','#253448','#f5f4ff','#ffffff'],Lavender:['#8969b6','#b17caa','#ffffff','#36274c','#f7efff','#ffffff'],Ocean:['#17647a','#288f92','#ffffff','#163e50','#e6f7f7','#ffffff'],Berry:['#772f58','#c15b83','#ffffff','#4c253d','#fff0f4','#ffffff'],Midnight:['#25243b','#c49a55','#303149','#f4eadb','#222335','#ffffff']};
function validCatalogFrame(f) {
 return f && [f.x,f.y,f.w,f.h,f.width,f.height].every(Number.isSafeInteger) &&
  f.x>=0 && f.y>=0 && f.w>0 && f.h>0 && f.width<=100000 && f.height<=100000 &&
  f.x+f.w<=f.width && f.y+f.h<=f.height;
}
function hasBookCover(book){return typeof book?.cover==='string'&&/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(book.cover)}
function coverCrop(b){const clamp=(v,min,max,f)=>Number.isFinite(Number(v))&&v!==''&&v!=null?Math.max(min,Math.min(max,Number(v))):f;return {zoom:clamp(b.coverZoom,1,3,1),x:clamp(b.coverX,0,100,50),y:clamp(b.coverY,0,100,50)}}
export {validCatalogFrame,hasBookCover,coverCrop}
// Phase 2 / #75: keep the prelaunch consumer UI free of the deprecated shopping workflow.
// Do not enable this switch until the retailer-backed redesign is approved.
export const SHOPPING_ENABLED=false;
const defaultHomeTiles=['physical','digital','read','tbr','wishlist','bookClub','signed','firstEdition','arc'];
const homeTileLabels={...(SHOPPING_ENABLED?{shop:'Before You Buy'}:{}),physical:'Owned Physical Books',digital:'Owned Digital Books',read:'Read',tbr:'To Be Read',wishlist:'Wishlist',bookClub:'Book Club',signed:'Signed Copies',firstEdition:'First Editions',arc:'Advanced Reader Copies',ebook:'Owned eBooks',audio:'Owned Audiobooks',favorites:'Favorites',borrowed:'Borrowed',reading:'Currently Reading',lendable:'Lendable Copies',shelves:'Virtual Bookshelf',collections:'Custom Collections',completeSets:'Completed Series',partialSets:'Incomplete Series',missingSetBooks:'Missing Series Books'};
const homeRowLabels={recommended:'Recommended for You',owned:'Inventory',recent:'Recently Added',finished:'Recently Read',reading:'Currently Reading',tbr:'To Be Read',wishlist:'Wishlist',favorites:'Favorites',bookClub:'Book Club',signed:'Signed Copies',firstEdition:'First Editions',arc:'Advanced Reader Copies',borrowed:'Borrowed'};
function homeTileSelection(prefs,includeHidden=false){if(typeof freeMobile==='function'&&freeMobile())return defaultHomeTiles.slice();if(!includeHidden&&prefs.showHomeTiles===false)return [];return Array.isArray(prefs.homeTiles)?[...new Set(prefs.homeTiles.filter(k=>Object.hasOwn(homeTileLabels,k)))]:SHOPPING_ENABLED?[...defaultHomeTiles,'shop']:defaultHomeTiles.slice()}
function homeRowSelection(prefs,includeHidden=false){
 const limited=typeof freeMobile==='function'&&freeMobile();
 const raw=!limited&&Array.isArray(prefs.homeRows)?prefs.homeRows.slice():[{source:'own',kind:'recent'}],seen=new Set();
 // Include established layouts on upgrade, and respect a later explicit opt-out.
 raw.push({source:'own',kind:'recommended'});
 return raw.filter(x=>x&&(includeHidden||(x.kind==='recommended'?prefs.hideRecommendations!==true:limited||prefs.showHomeSliders!==false))&&typeof x.source==='string'&&(x.source==='own'||/^[a-f0-9]{64}$/.test(x.source))&&Object.hasOwn(homeRowLabels,x.kind)&&(x.source==='own'||['owned','recent','finished','reading','tbr','wishlist'].includes(x.kind))).filter(x=>{const k=x.source+':'+x.kind;if(seen.has(k))return false;seen.add(k);return true}).map(x=>({source:x.source,kind:x.kind}));}
function symmetricHomeRows(n,columns=3){if(n<=0)return [];if(columns<=1)return Array(n).fill(1);if(columns===2||n===2||n===4)return [...Array(Math.floor(n/2)).fill(2),...(n%2?[1]:[])];if(n%3===0)return Array(n/3).fill(3);if(n%3===2){const rows=Array(Math.floor(n/3)).fill(3);rows.splice(Math.floor(rows.length/2),0,2);return rows}if(n===1)return [1];const rows=Array(Math.floor(n/3)-1).fill(3);return [2,...rows,2];}
function readDate(b){return (b.readings||[]).map(x=>x.finished||'').concat(b.sharedLastRead||'').sort().at(-1)||''}
function rowBooks(kind,rows){let result=rows.slice();if(kind==='recent')return result.filter(b=>b.added).sort((a,b)=>String(b.added).localeCompare(String(a.added)));if(kind==='finished')return result.filter(b=>readDate(b)).sort((a,b)=>readDate(b).localeCompare(readDate(a)));if(kind==='reading')return result.filter(b=>b.status==='Reading'||b.sharedReading===true).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')));return result.filter(b=>libraryMatches(b,{mode:kind})).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')))}
function setProgress(set,rows=[] ){const members=set.members||[],held=members.filter(m=>rows.some(b=>b.id===m.bookId&&b.owned&&!b.borrowed)).length;return {held,total:members.length,complete:!!set.contentsConfirmed&&members.length>0&&held===members.length}}
const badgeSymbols={
 "owned": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M7.5 12l3 3 6-6",
 "wishlist": "M12 21 3.6 12.3C-1 6 7 0 12 6.5 17 0 25 6 20.4 12.3Z",
 "tbr": "M5 3h14v18l-7-5-7 5ZM9 7h6",
 "read": "M4 19V5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0 0 4h13M8 10l2.5 2.5L16 7",
 "book club": "M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21v-2c0-7 15-7 15 0v2M18 4q5 3 0 6m1 4q4 2 3 6",
 "currently reading": "M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4q-5-1-10 2v15",
 "physical": "M2 4h5v16H2zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z",
 "paperback": "M4 2.5h11l5 5v14H4zM15 3v5h5M8 3v18",
 "hardcover": "M4 19V5q0-2 2-2h14v14H6a2 2 0 0 0 0 4h14M18 17v4M8 3v14",
 "mass market paperback": "M5 4h14v17H5zM9 2h8M9 8h6M9 12h6M9 16h3",
 "ebook": "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 7h8M8 11h7M11 18h2",
 "kindle ebook": "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 6v8M14 6l-6 5m3-2 4 5M11 18h2",
 "audiobook": "M3 15v-3a9 9 0 0 1 18 0v3M3 13h4v8H5q-2 0-2-2ZM21 13h-4v8h2q2 0 2-2Z",
 "other": "M3 3h9l10 10-9 9L3 12ZM8 7v1",
 "borrowed": "M10 4h10v16H10M3 12h12m-5-5 5 5-5 5",
 "lendable": "M13 4H3v16h10M8 12h13m-5-5 5 5-5 5",
 "inventory": "M3 3h18v18H3zM7 8h.1M11 8h6M7 12h.1M11 12h6M7 16h.1m4 0H17",
 "recently added": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v10M7 12h10",
 "recently read": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2",
 "signed copy": "M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-6 2ZM14 6l4 4M4 16l4 4m5 1h8",
 "first edition": "M18 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM8 13l-3 9 7-4 7 4-3-9M11 7l1-1v4",
 "arc": "M4 21V5q0-2 2-2h5M4 19q0-2 2-2h14v4H6q-2 0-2-2M17 2l1.5 4.5L23 8l-4.5 1.5L17 14l-1.5-4.5L11 8l4.5-1.5Z"
};
function badgeStyle(label){
 const colors={owned:'#b9e0b1',physical:'#d0d7ec',paperback:'#bacefc',hardcover:'#8edbd3','mass market paperback':'#a3d9fa',audiobook:'#ffc69b',ebook:'#d1bbf5','kindle ebook':'#bfe68a',other:'#dad9cc',read:'#f6c7db','currently reading':'#fff0a1',borrowed:'#ffaead','book club':'#edaafa',tbr:'#9fe9f9',wishlist:'#ffc4ee',lendable:'#a5f2d0',inventory:'#c2dba3','recently added':'#efc6b4','recently read':'#d6ecfc'};
 const key=String(label).trim().toLowerCase().replace(/\s+/g,' ');
 const aliases={'audio book':'audiobook','e-book':'ebook','kindle e-book':'kindle ebook','hardback':'hardcover','to be read':'tbr','finished':'read','reading':'currently reading','currently listening':'currently reading','listening':'currently reading'};
 const name=Object.hasOwn(aliases,key)?aliases[key]:key;
 // Imported format names also keep a stable color in every library and theme.
 const color=Object.hasOwn(colors,name)?colors[name]:'hsl('+Array.from(name).reduce((h,c)=>(h*31+c.codePointAt(0))%360,0)+',65%,83%)';
return {color,name,path: Object.hasOwn(badgeSymbols,name)?badgeSymbols[name]:badgeSymbols.other}}
export {badgeStyle,lendableCopy,discoveryIdentity,sharedAuthorKey}
function editionAddress(value){
 try{
  const s=String(value||'').trim(),url=new URL(s);
  return /^https:\/\//i.test(s)&&!url.username&&!url.password&&s.length<=2048?url.href:'';
 }catch{return ''}
}
export {editionAddress,setKind,isbnNotIssued}
function discoveryIdentity(b){
 const isbn=validISBN(cleanISBN(b?.isbn||''))?normISBN(b.isbn):'';
 const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/g,' ').trim();
 const title=clean(b?.title),author=clean(b?.author);
 return {isbn,work:title&&author?title+'|'+author:'',format:media(b||{})};
}
function discoveryMatch(a,b){const x=discoveryIdentity(a),y=discoveryIdentity(b);if(x.isbn&&x.isbn===y.isbn)return 'edition';return x.work&&x.work===y.work?'title':''}
function sharedAuthorKey(value){return String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()}
function matchingReference(b){
 if(!b)return null;
 if(b.sourceId==='catalog'){const isbn=discoveryIdentity(b).isbn;return isbn?{source:'catalog',id:isbn}:null}
 const id=b.sourceId?b.sharedRecordId:b.id,source=b.sourceId||'own';
 return typeof id==='string'&&id.length>0&&id.length<=1500&&typeof source==='string'&&source.length<=100?{source,id}:null;
}
function sameMatchingReference(a,b){return !!a&&!!b&&a.source===b.source&&a.id===b.id}
export {matchingReference,sameMatchingReference}
function discoverySameRecord(a,b){const x=discoveryIdentity(a),y=discoveryIdentity(b);return x.isbn&&y.isbn?x.isbn===y.isbn:!!(x.work&&x.work===y.work&&x.format===y.format)}
function discoveryCopy(b,kind,id,added){
 if(!['tbr','wishlist'].includes(kind)||!String(b.title||'').trim())throw Error('Invalid shared book');
 const out={id,added,owned:false,borrowed:false,bookClub:false,tbr:kind==='tbr',wishlist:kind==='wishlist',status:'Not started',rating:0,readings:[]};
 for(const k of ['title','author','isbn','publisher','published',...(/audio/i.test(b.format||'')?['narrator','durationMinutes']:['pages']),'genre','series','volume','language','edition','format','description']){
  if(typeof b[k]==='string'||typeof b[k]==='number'&&Number.isFinite(b[k]))out[k]=b[k];
 }
 if(typeof b.cover==='string'&&/^https:\/\/(books\.google\.[a-z.]+|covers\.openlibrary\.org)\//i.test(b.cover)&&b.cover.length<=2000)out.cover=b.cover;
 return out;
}
function wishlistMatchesShared(b,local=[] ){return !!(b.sourceId&&b.owned===true&&local.some(w=>w.wishlist===true&&discoveryMatch(w,b)))}
// Shared records remain view-only; only explicit public bibliographic copies enter personal lists.
const loanStatusLabels={requested:'Awaiting approval',approved:'Approved · awaiting handover',active:'On loan',returnPending:'Return reported · awaiting confirmation',returned:'Returned',declined:'Declined',cancelled:'Cancelled',expired:'Expired'};
const loanClosed=s=>['returned','declined','cancelled','expired'].includes(s);
function lendableCopy(b){return b?.owned===true&&b.borrowed!==true&&media(b)==='physical'&&b.lendable===true}
function loanActions(direction,status){
 const lender=direction==='lending';
 if(status==='requested')return lender?[['loanApprove','Approve'],['loanDecline','Decline']]:[['loanCancel','Withdraw Request']];
 if(status==='approved')return lender?[['loanHandover','Confirm Handover'],['loanCancel','Cancel Loan']]:[['loanCancel','Cancel Request']];
 if(status==='active')return lender?[['loanChangeDue','Save Return Date'],['loanConfirmReturn','Confirm Book Returned']]:[['loanReturnRequest','Report Book Returned']];
 if(status==='returnPending'&&lender)return [['loanConfirmReturn','Confirm Book Returned']];
 return [];
}
export {loanStatusLabels,loanClosed,loanActions,discoverySameRecord,discoveryCopy,discoveryMatch,wishlistMatchesShared}
function libraryMatches(b,f,local=[],restricted=false){
 const limited=restricted;
 if(limited){
  if(b.sourceId||!['all','owned','physical','digital','read','borrowed','bookClub','ebook','audio','tbr','wishlist','favorites','signed','firstEdition','arc'].includes(f.mode||'all'))return false;
  f={search:f.search,mode:f.mode};
 }
 function addedInPeriod(value,period,now=new Date()){if(!period)return true;const stamp=typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(value+'T00:00:00'):new Date(value);if(!Number.isFinite(stamp.getTime()))return false;const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()),end=new Date(start);end.setDate(end.getDate()+1);if(period==='year')start.setMonth(0,1);else if(period==='lastyear'){start.setFullYear(start.getFullYear()-1,0,1);end.setFullYear(now.getFullYear(),0,1);end.setHours(0,0,0,0)}else if(period!=='today'){const days=Number(period);if(![3,7,30,90].includes(days))return false;start.setDate(start.getDate()-days+1)}return stamp>=start&&stamp<end}
 const v122QueryText=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 const mode=f.mode||'all',own=!b.sourceId,held=b.owned&&!b.borrowed;
 const matches=mode==='lendable'?own&&lendableCopy(b):mode==='wishlistMatches'?wishlistMatchesShared(b,local):mode==='digital'?b.owned&&!b.borrowed&&media(b)!=='physical':mode==='read'?own&&b.status==='Finished':mode==='borrowed'||mode==='bookClub'?own&&b[mode]===true:mode==='owned'?b.owned&&!b.borrowed:mode==='all'||mode==='favorites'&&own&&b.rating===5||mode==='arc'&&b.owned&&!b.borrowed&&b.arc===true||(['physical','ebook','audio'].includes(mode)?b.owned&&!b.borrowed&&media(b)===mode:['signed','firstEdition'].includes(mode)?b.owned&&!b.borrowed&&media(b)==='physical'&&b[mode]===true:b[mode]===true);
 const publication=Number(String(b.published||'').match(/\\b\\d{4}\\b/)?.[0]||0);const replacementKnown=b.replacementValue!==null&&b.replacementValue!==undefined&&b.replacementValue!==''&&Number.isFinite(Number(b.replacementValue));const query=v122QueryText(f.search||'');const haystack=(limited?[b.title,b.author,b.additionalAuthors]:[b.title,b.subtitle,b.author,b.additionalAuthors,b.publisher,b.genre,...bookGenres(b),b.isbn,b.asin,b.series,own?b.boxedSet:"",b.volume,b.edition,b.language,own&&held?b.shelf:'',own&&held?b.signedBy:'',own&&held?b.signingEvent:'',own?b.notes:'',own?b.quotes:'',b.sourceName]).map(v122QueryText).join(' ');return matches&&addedInPeriod(b.added,f.dateAdded)&&(!f.language||b.language===f.language)&&(!f.valuation||own&&held&&media(b)==='physical'&&(f.valuation==='valued'?replacementKnown:!replacementKnown))&&(!f.genre||genreLabels(b).includes(f.genre))&&(!f.status||own&&b.status===f.status)&&(!f.author||String(b.author||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()===String(f.author||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase())&&(!f.series||b.series===f.series)&&(!f.format||media(b)===f.format)&&(!f.year||String(b.published||'').match(/\b\d{4}\b/)?.[0]===f.year)&&(!f.feature||held&&b[f.feature]===true)&&haystack.includes(query);
}
function v122CompareLibrary(x,y,sort){if(sort==='finished')return readDate(y).localeCompare(readDate(x));if(sort==='recent')return String(y.added||'').localeCompare(String(x.added||''));if(sort==='updated')return String(y.updatedAt||y.added||'').localeCompare(String(x.updatedAt||x.added||''));if(sort==='oldest')return String(x.added||'').localeCompare(String(y.added||''));if(['rating','price','replacementValue','volume'].includes(sort)){const a=Number(x[sort]),b=Number(y[sort]),valid=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));return (valid(x[sort])?0:1)-(valid(y[sort])?0:1)||(valid(x[sort])&&valid(y[sort])?b-a:0)}if(sort==='published')return String(y.published||'').localeCompare(String(x.published||''));return String(x[sort]||'').localeCompare(String(y[sort]||''))}
function libraryPage(rows,requestedPage=1){
 const size=25,total=rows.length,pages=Math.max(1,Math.ceil(total/size)),number=Number(requestedPage);
 const requested=Number.isFinite(number)?Math.max(1,Math.floor(number)):1,page=Math.min(pages,requested),offset=(page-1)*size;
 return {items:rows.slice(offset,offset+size),page,pages,total,start:total?offset+1:0,end:Math.min(total,offset+size),requested};
}
function libraryPageLinks(current,total){
 const pages=Number.isSafeInteger(total)&&total>0?total:1;
 const page=Number.isSafeInteger(current)?Math.max(1,Math.min(pages,current)):1;
 if(pages<=7)return Array.from({length:pages},(_,i)=>i+1);
 if(page<=4)return [1,2,3,4,5,null,pages];
 if(page>=pages-3)return [1,null,pages-4,pages-3,pages-2,pages-1,pages];
 return [1,null,page-1,page,page+1,null,pages];
}
 const modes=[['all','All Books'],['owned','All Owned Books'],['physical','Owned Physical Books'],['digital','Owned Digital Books'],['read','Finished Books'],['borrowed','Borrowed Books'],['lendable','Lendable Books'],['bookClub','Book Club'],['ebook','Owned eBooks'],['audio','Owned Audiobooks'],['tbr','To Be Read'],['wishlist','Wishlist'],['favorites','Favorites'],['signed','Signed Copies'],['firstEdition','First Editions'],['arc','Advance Reader Copies (ARCs)']];
const librarySorts=[{"id":"title","name":"Title A–Z"},{"id":"author","name":"Author A–Z"},{"id":"published","name":"Publication Date"},{"id":"volume","name":"Series Volume"},{"id":"recent","name":"Recently Added"},{"id":"oldest","name":"Oldest Added"},{"id":"updated","name":"Recently Updated"},{"id":"finished","name":"Recently Read"},{"id":"rating","name":"Highest Rated"},{"id":"price","name":"Purchase Price"},{"id":"replacementValue","name":"Replacement Value"}]
export {modes,librarySorts,v122CompareLibrary,readDate}
const fields=[['title','Title'],['author','Author(s)'],['isbn','ISBN'],['publisher','Publisher'],['published','Publication Date'],['pages','Total Pages','number'],['genre','Genre / Categories'],['series','Series'],['volume','Volume'],['language','Language'],['shelf','Bookcase / Shelf'],['acquired','Date Acquired','date'],['edition','Edition']];
export {fields,homeTileLabels,homeRowLabels,homeTileSelection,homeRowSelection,rowBooks,libraryMatches,libraryPage,libraryPageLinks,setProgress}
function normalizedGenre(b){const raw=String(b.genre||'').trim();if(!raw)return 'Uncategorized';if(b.genreManual===true)return raw;const s=raw.replace(/nyt:[^,;]+/gi,'').replace(/new york times bestseller/gi,'').toLowerCase();const rules=[[/juvenile fiction|children.s fiction|children.s literature/,'Children’s Fiction'],[/young adult/,'Young Adult'],[/historical/,'Historical Fiction'],[/romantasy|fantasy.*romance|romance.*fantasy/,'Romantasy'],[/contemporary.*romance|romance.*contemporary/,'Contemporary Romance'],[/romance/,'Romance'],[/science fiction|sci-fi/,'Science Fiction'],[/fantasy/,'Fantasy'],[/mystery|detective/,'Mystery'],[/thriller|suspense/,'Thriller'],[/horror/,'Horror'],[/biography|autobiography|memoir/,'Biography & Memoir'],[/nonfiction|non-fiction/,'Nonfiction'],[/history/,'History'],[/poetry/,'Poetry'],[/self.help/,'Self-Help'],[/cook|recipes/,'Cooking'],[/literary|american literature/,'Literary Fiction'],[/fiction/,'Fiction']];for(const [pattern,label] of rules)if(pattern.test(s))return label;return raw.length<=45&&!/[,;:]|bestseller/i.test(raw)?raw:'Other'}
function bookGenres(b){
 const clean=xs=>[...new Map(xs.map(x=>String(x||'').trim()).filter(x=>x&&!/^(nyt:|new york times bestseller|bestseller(?: list)?$)/i.test(x)).map(x=>[x.toLowerCase(),x])).values()];
 if(Array.isArray(b.genres)&&b.genres.length)return clean(b.genres.flatMap(x=>String(x||'').split(/[,;|]/)));
 if(!b.genre)return [];
 if(b.genreManual===true)return clean(String(b.genre).split(/[,;|]/));
 const raw=String(b.genre).replace(/nyt:[^,;|]+/gi,'').replace(/new york times bestseller/gi,'').trim();
 const parts=raw.split(/[,;|]/).map(x=>x.trim()).filter(Boolean),groups=[];let group=[];
 const flush=()=>{if(group.length){groups.push(group.join(', '));group=[]}};
 for(const p of parts){if(/^fiction(?:\s*\/|$)|^nonfiction(?:\s*\/|$)/i.test(p)){flush();group=[p]}else if(group.length)group.push(p);else groups.push(p)}flush();
 return clean(groups.map(g=>{if(/post[- ]apocalyptic/i.test(g))return 'Post-Apocalyptic';if(/family life/i.test(g))return 'Family Fiction';if(/psychological.*thriller|thriller.*psychological/i.test(g))return 'Psychological Thriller';if(/dark romance/i.test(g))return 'Dark Romance';if(/electri(?:c|cal).*wiring/i.test(g))return 'Electrical / Technical';return normalizedGenre({genre:g})})).filter(x=>x!=='Other'||groups.length===1)
}
function genreLabels(b){const tags=bookGenres(b);return tags.length?tags:['Uncategorized']}
const signatureFields=['signaturePhoto','signatureType','signedBy','signedDate','signingEvent','signatureNotes'];
export function clearSignatureDetails(book){for(const k of signatureFields)delete book[k];return book;}
const ownershipFields=['shelf','acquired','signed','firstEdition','arc',...signatureFields];
const valuationFields=[
 'retailValue','retailSource','retailDate','marketValue','replacementValue','replacementQuote',
 'valuationSource','valuationDate','valuationNotes','valuationHistory','insuranceDocuments'
];
function ownsCopy(b){return b.owned===true&&!b.borrowed}
function canValueCopy(b){return ownsCopy(b)&&!b.wishlist&&!!String(b.format||'').trim()&&media(b)==='physical'}
function canRecordPrice(b){return !b.borrowed&&!b.wishlist}
function applyOwnership(book,previous){
 const explicitlyTurnedOff=book.signed===false&&previous?.signed===true;
 // Do not expose dormant data or overwrite it when an unrelated field is saved.
 function inactive(key){
  if(previous&&Object.hasOwn(previous,key))book[key]=previous[key];
  else delete book[key];
 }
 if(!ownsCopy(book)){
  ownershipFields.forEach(inactive);
  if(book.lendable)book.lendable=false;
 }
 if(explicitlyTurnedOff){book.signed=false;clearSignatureDetails(book);}
 else if(ownsCopy(book)&&!book.signed){book.signed=false;clearSignatureDetails(book);}
 if(!canValueCopy(book))valuationFields.forEach(inactive);
 if(!canRecordPrice(book))inactive('price');
 return book;
}
function formatSpecificBook(book){
 delete book.priority;delete book.condition;
 const keys=media(book)==='audio'?['pages','currentPage']:['narrator','durationMinutes','listeningMinutes','listeningPercent'];
 for(const k of keys)delete book[k];
 for(const k of ['listeningMinutes','listeningPercent'])if(book[k]==null)delete book[k];
 return book;
}
function isbnNotIssued(b){return b?.noISBN===true&&!String(b.isbn||'').trim()}
// Optional for completeness does not mean "No ISBN Issued". Only the reader
// can make that assertion. Keep identifiers available for lookups and linking.
function amazonReadingPlatform(b){
 return /\b(?:kindle|amazon|audible|kdp)\b|\bprime reading\b/i.test((b.format||'')+' '+(b.digitalPlatform||''));
}
function supportsASIN(b){return /^(?:Audiobook|Kindle eBook)$/i.test(String(b.format||'').trim())}
function isbnOptionalForFormat(b){
 const kind=media(b);
 // Keep the ISBN exemption on older eBook records that already have an Amazon identifier.
 return kind==='audio'||kind==='ebook'&&(amazonReadingPlatform(b)||validASIN(b.asin));
}
// Collection Health must wait for a format before assuming print-only fields apply.
function hasBookFormat(b){return typeof b.format==='string'&&b.format.trim().length>0}
function isbnAuditApplies(b){
 return !!String(b.isbn??'').trim()||(hasBookFormat(b)&&!isbnNotIssued(b)&&!isbnOptionalForFormat(b));
}
function enteredASIN(b){return supportsASIN(b)&&!!String(b.asin??'').trim()}
function identifierAuditApplies(b){return isbnAuditApplies(b)||enteredASIN(b)}
function validBookIdentifier(b){
 const isbn=String(b.isbn??'').trim();
 return (/^[0-9X\s-]+$/i.test(isbn)&&validISBN(cleanISBN(isbn)))||(supportsASIN(b)&&validASIN(b.asin));
}
function editionAuditApplies(b,evidence){
 // A format, an identifier or a work-level match alone says nothing about
 // whether the publisher gave this copy a particular edition designation.
 if(String(b.edition??'').trim())return true;
 if(b.firstEdition===true&&b.owned===true&&!b.borrowed&&media(b)==='physical')return true;
 return hasEditionEvidence(evidence);
}
function hasEditionEvidence(evidence){
 if(evidence?.editionMatched!==true&&evidence?.edition!==true)return false;
 const value=String(evidence.values?.edition??'').trim();
 return !!value&&!/^(?:n\/?a|none|unknown|not (?:applicable|available|specified)|[-–—]+)$/i.test(value);
}
const auditPresent=v=>typeof v==='string'?v.trim().length>0:v!==undefined&&v!==null;
const auditText=(b,k)=>typeof b[k]==='string'?b[k].trim().length>0:auditPresent(b[k]);
function seriesAuditApplicability(b,sets){
 const has=v=>typeof v==='string'?v.trim().length>0:typeof v==='number'&&Number.isFinite(v);
 const links=sets.filter(s=>setKind(s)==='series').flatMap(s=>s.members.filter(m=>b.id&&m.bookId===b.id));
 return {series:has(b.series)||has(b.volume)||links.length>0,volume:has(b.volume)||links.some(m=>has(m.volume))};
}
function healthPercent(complete,total){return total>0?Math.floor(100*complete/total):0}
function setKind(s){return s.kind==='box'||s.kind!=='series'&&s.isbn?'box':'series'}
function catalogFieldPresent(value){return value!==undefined&&value!==null&&String(value).trim()!==''&&value!==0}
function seriesState(prefs={}){if(typeof freeMobile==='function'&&freeMobile())return [];return Array.isArray(prefs.seriesSets)?prefs.seriesSets.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.members)):[]}
function collectionState(prefs={}){return Array.isArray(prefs.customCollections)?prefs.customCollections.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.bookIds)):[]}
const known=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0
function audit(books,settings,evidence=new Map()){const editionEvidence=evidence,healthEvidence=b=>evidence.get(b);const indexedSets=new Map();for(const set of seriesState(settings))if(setKind(set)==='series')for(const m of set.members){if(!m.bookId)continue;if(!indexedSets.has(m.bookId))indexedSets.set(m.bookId,[{kind:'series',members:[]}]);indexedSets.get(m.bookId)[0].members.push(m)}
const audioOnly=b=>media(b)==='audio',pageBased=b=>hasBookFormat(b)&&!audioOnly(b),digitalOnly=b=>media(b)!=='physical',ownedPhysical=canValueCopy,signedOnly=b=>ownedPhysical(b)&&b.signed===true,seriesAudit=b=>{const current=seriesAuditApplicability(b,seriesState(settings)),v=healthEvidence(b)?.values||{};return {series:current.series||catalogFieldPresent(v.series)||catalogFieldPresent(v.volume),volume:current.volume||catalogFieldPresent(v.volume)}},finishedOnly=b=>b.status==='Finished',valueOnly=b=>ownedPhysical(b)&&(known(b.marketValue)||known(b.replacementValue)),wishOnly=b=>b.wishlist===true,readingOnly=b=>b.status==='Reading',always=()=>true;const T=(k,l,ap=always,optional=true,test=b=>auditText(b,k))=>({k,l,ap,optional,test});const N=(k,l,ap=always,optional=true,test=b=>known(b[k]))=>T(k,l,ap,optional,test);const F=(k,l,ap=always)=>T(k,l,ap,true,b=>typeof b[k]==='boolean');const O=(k,l,ap=always)=>T(k,l,ap,true,b=>typeof b[k]==='boolean'||!b[k]);const groups=[
['Core Bibliographic Details',[T('title','Title',always,false),T('author','Author(s)',always,false),T('format','Format',always,false,hasBookFormat),T('isbn','Valid ISBN or ASIN',identifierAuditApplies,false,validBookIdentifier),T('published','Publication Date',always,false),T('cover','Cover Photo',always,false,b=>auditText(b,'cover')||b.demo===true)]],['Optional Bibliographic Details',[T('publisher','Publisher'),N('pages','Page count',pageBased,true,b=>known(b.pages)&&Number(b.pages)>0),T('genre','Genre / categories'),T('series','Series',b=>seriesAudit(b).series),T('volume','Series volume',b=>seriesAudit(b).volume),T('language','Language'),T('edition','Edition',b=>editionAuditApplies(b,editionEvidence.get(b)))]],
['Ownership & Organization',[T('collections','Collections',always,true,b=>['owned','tbr','wishlist','bookClub','borrowed'].some(k=>b[k]===true)||['Reading','Finished'].includes(b.status)),F('owned','Ownership flag'),O('tbr','To-be-read flag'),O('wishlist','Wishlist flag'),T('shelf','Bookcase / shelf',ownedPhysical),T('acquired','Date acquired',ownsCopy),O('signed','Signed-copy designation',ownedPhysical),O('firstEdition','First-edition designation',ownedPhysical),O('arc','Advance Reader Copy (ARC) designation',ownsCopy)]],
['Digital & Audiobook Details',[T('digitalPlatform','Digital platform',digitalOnly),T('narrator','Narrator',audioOnly),N('durationMinutes','Audiobook duration',audioOnly,true,b=>known(b.durationMinutes)&&Number(b.durationMinutes)>0)]],
['Signed Copy Details',[T('signatureType','Signature type',signedOnly),T('signedBy','Signed by',signedOnly),T('signedDate','Date signed',signedOnly),T('signingEvent','Signing event / location',signedOnly),T('signatureNotes','Inscription / memories',signedOnly),T('signaturePhoto','Signature photograph',signedOnly)]],
['Financial & Valuation',[N('retailValue','Original retail price',ownedPhysical),N('marketValue','Estimated market value',ownedPhysical),N('replacementValue','Replacement cost',ownedPhysical),T('valuationSource','Valuation source',valueOnly),T('valuationDate','Valuation date',valueOnly),T('valuationNotes','Valuation notes / evidence',valueOnly)]],
['Reading Journal',[T('status','Reading status',always,true),N('currentPage','Current page',b=>readingOnly(b)&&pageBased(b)),N('rating','Personal rating',finishedOnly,true,b=>Number(b.rating)>=0.25&&Number(b.rating)<=5),T('notes','Thoughts & feelings'),T('quotes','Favorite quotes'),T('readings','Reading history',b=>readingOnly(b)||finishedOnly(b),true,b=>Array.isArray(b.readings)&&b.readings.length>0),T('started','Reading start date',b=>readingOnly(b)||finishedOnly(b),true,b=>b.readings?.some(r=>r.started)),T('finished','Reading finish date',finishedOnly,true,b=>b.readings?.some(r=>r.finished))]]
];return groups.map(([title,fields])=>({title,fields:fields.map(f=>{const applicable=books.filter(f.ap);return {...f,total:applicable.length,missing:applicable.filter(b=>!f.test(b))}})}))}
export {tabs,manage,themes,genreLabels,bookGenres,applyOwnership,formatSpecificBook,canValueCopy,canRecordPrice,ownsCopy,supportsASIN,validASIN,audit,healthPercent,known,collectionState,seriesState}