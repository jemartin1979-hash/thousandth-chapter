import {validISBN,normISBN,cleanISBN} from '../port/core'
import {themes,homeTileSelection,homeRowSelection,applyOwnership,formatSpecificBook} from './rules'
function withoutRetiredBookFields(book){const {wishNotes,priority,condition,...rest}=book;return rest}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function equalCanonical(a,b){const norm=x=>Array.isArray(x)?x.map(norm):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,norm(x[k])])):x;return equal(norm(a),norm(b))}
import {premiumBookKeys} from './planRules'
function libraryCsv(rows,basic=false){
 const keys=[
  'title','author','isbn','genre','publisher','published','pages','series','format','owned',
  'tbr','wishlist','status','rating','shelf','notes','signed','firstEdition','arc','price',
  'signatureType','signedBy','signedDate','signingEvent','signatureNotes','retailValue',
  'marketValue','replacementValue','valuationSource','valuationDate','valuationNotes',
  'digitalPlatform','asin','narrator','durationMinutes','listeningMinutes','listeningPercent','volume','edition',
  'language','acquired','bookClub','borrowed','borrowedSource','returnDueDate',
  'currentPage','quotes','added','noISBN','boxedSet','started','finished','copyMemories',
 ].filter(key=>!basic||!premiumBookKeys.includes(key));
 const cell=value=>{
  let text=String(value??'');
  if(/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
 };
 return [keys.join(','),...rows.map(book=>{
  book=applyOwnership(formatSpecificBook({...book}));
  const dates=book.readings?.at(-1);
  return keys.map(key=>cell(key==='started'||key==='finished'?dates?.[key]:
   key==='genre'&&!book.genre&&Array.isArray(book.genres)?book.genres.join(', '):key==='copyMemories'&&Array.isArray(book.copyMemories)?JSON.stringify(book.copyMemories):book[key])).join(',');
 })].join('\r\n');
}
function parseGoodreadsCSV(text){const rows=[];let row=[],field='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else quoted=false}else field+=c}else if(c==='"'&&!field)quoted=true;else if(c===','){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field=''}else field+=c}if(quoted)throw Error('Incomplete quoted CSV field');row.push(field);if(row.some(v=>v.trim()))rows.push(row);const headers=(rows.shift()||[]).map(s=>s.replace(/^\uFEFF/,'').trim());if(!['Book Id','Title','Author','Exclusive Shelf'].every(k=>headers.includes(k)))throw Error('Choose an original Goodreads library export CSV.');if(rows.length>25000)throw Error('Import at most 25,000 records per file.');if(rows.some(r=>r.length!==headers.length))throw Error('CSV has inconsistent columns. Re-export from Goodreads.');return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])))}
function grDate(s){const m=String(s||'').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return '';const date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');const d=new Date(date+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===date?date:''}
function grFormat(s){s=String(s||'').trim();if(/kindle/i.test(s))return 'Kindle eBook';if(/ebook|e-book|nook/i.test(s))return 'eBook';if(/audio|audible/i.test(s))return 'Audiobook';if(/mass market/i.test(s))return 'Mass market paperback';if(/paperback/i.test(s))return 'Paperback';if(/hardcover/i.test(s))return 'Hardcover';if(/library binding|spiral|boxed set/i.test(s))return 'Other';return ''}
function grOwned(r,shelf){return Number(r['Owned Copies'])>0||String(r.Bookshelves||'').split(',').some(s=>s.trim().toLowerCase()===shelf.toLowerCase()&&shelf!=='')}
function grRecord(r,o){const key=String(r['Book Id']).trim(),title=r.Title.trim();if(!/^\d+$/.test(key)||!title)return null;const raw=[r.ISBN13,r.ISBN].map(v=>cleanISBN(String(v||'').replace(/^="|"$|^'/g,''))).find(v=>validISBN(v));const format=grFormat(r.Binding),ownedSource=grOwned(r,o.shelf),unknown=ownedSource&&!format,owned=ownedSource&&!!format;const shelf=r['Exclusive Shelf'],status=({read:'Finished','currently-reading':'Reading','did-not-finish':'Did not finish'})[shelf]||'Not started',date=grDate(r['Date Read']),added=grDate(r['Date Added']);const b={id:'goodreads-'+key,goodreadsId:key,title,author:r.Author.trim(),additionalAuthors:r['Additional Authors']||'',isbn:raw?normISBN(raw):'',publisher:r.Publisher||'',published:r['Year Published']||'',originalPublicationYear:r['Original Publication Year']||'',pages:format!=='Audiobook'&&Number(r['Number of Pages'])>0?Number(r['Number of Pages']):'',format,goodreadsBinding:r.Binding||'',goodreadsShelves:r.Bookshelves||'',goodreadsExclusiveShelf:shelf,goodreadsOwnedCopies:Math.max(0,Number(r['Owned Copies'])||0),goodreadsOwned:ownedSource,goodreadsOwnershipReview:unknown,owned,tbr:shelf==='to-read',wishlist:false,status,rating:o.ratings?Math.min(5,Math.max(0,Number(r['My Rating'])||0)):0,readings:o.history&&date?[{started:'',finished:date,note:''}]:[],added:added?added+'T00:00:00.000Z':'',cover:''};if(o.history)b.goodreadsReadCount=Math.max(0,Number(r['Read Count'])||0);if(o.reviews){b.notes=[r['My Review'],r['Private Notes']].filter(Boolean).join('\n\n');b.goodreadsReview=r['My Review']||'';b.goodreadsPrivateNotes=r['Private Notes']||''}return b}
function grIdentity(b){return String(b.title||'').trim().toLowerCase().replace(/\s+/g,' ')+'|'+String(b.author||'').trim().toLowerCase().replace(/\s+/g,' ')}
function grPlan(rows,existing,o){const byId=new Map(),byISBN=new Map(),byTitle=new Map(),changes=[],stats={added:0,merged:0,skipped:0,conflicts:0,invalid:0,unknown:0};function addIndex(map,key,b){if(!key)return;const set=map.get(key)||new Set();set.add(b.id);map.set(key,set)}const current=new Map(existing.map(b=>[b.id,b]));function index(b){if(b.demo)return;addIndex(byId,b.goodreadsId||(/^goodreads-\d+$/.test(b.id)?b.id.slice(10):''),b);if(validISBN(cleanISBN(b.isbn||'')))addIndex(byISBN,normISBN(b.isbn),b);if(b.title&&b.author)addIndex(byTitle,grIdentity(b),b)}existing.forEach(index);const planned=new Map(),seen=new Set();for(const r of rows){if(o.scope==='owned'&&!grOwned(r,o.shelf)||o.scope==='read'&&r['Exclusive Shelf']!=='read'||o.scope==='tbr'&&r['Exclusive Shelf']!=='to-read')continue;const b=grRecord(r,o);if(!b){stats.invalid++;continue}if(seen.has(b.goodreadsId)){stats.skipped++;continue}seen.add(b.goodreadsId);if(b.goodreadsOwnershipReview)stats.unknown++;let ids=byId.get(b.goodreadsId)||byISBN.get(b.isbn);if(!ids?.size){const candidates=byTitle.get(grIdentity(b));if(candidates?.size){const eligible=[...candidates].filter(id=>{const x=current.get(id);return !x.goodreadsId&&(!x.isbn||!b.isbn||normISBN(x.isbn)===b.isbn)&&(!x.format||!b.format||x.format===b.format)});if(eligible.length)ids=new Set(eligible);else{stats.conflicts++;continue}}}if(ids?.size>1){stats.conflicts++;continue}const id=ids?.values().next().value;if(id){const old=current.get(id);if(o.merge==='skip'||old.goodreadsId&&old.goodreadsId!==b.goodreadsId){stats.skipped++;continue}const next={...old};for(const k of ['goodreadsId','additionalAuthors','isbn','publisher','published','originalPublicationYear','pages','format','goodreadsBinding','goodreadsShelves','goodreadsExclusiveShelf','goodreadsOwnedCopies','goodreadsOwned','goodreadsOwnershipReview','goodreadsReadCount','goodreadsReview','goodreadsPrivateNotes','notes'])if((old[k]===undefined||old[k]===null||old[k]==='')&&b[k]!==undefined&&b[k]!=='')next[k]=b[k];if(!old.rating&&b.rating)next.rating=b.rating;if(o.history&&!(old.readings||[]).length&&b.readings.length)next.readings=b.readings;if(equalCanonical(old,next)){stats.skipped++;continue}planned.set(id,{id,old:planned.get(id)?.old||old,next});current.set(id,next);index(next);stats.merged++}else{if(current.has(b.id)){stats.conflicts++;continue}current.set(b.id,b);index(b);planned.set(b.id,{id:b.id,next:b});stats.added++}}return {changes:[...planned.values()],stats}}
const importSources={
 goodreads:{name:'Goodreads',help:'Export your library CSV from Goodreads Import/Export. Choose the original export file.'},
 storygraph:{name:'The StoryGraph',help:'In the browser, open Manage Account → Manage Your Data → Export StoryGraph Library. Download the CSV.'},
 librarything:{name:'LibraryThing',help:'Open Import/Export and download Tab-Delimited Text (not Excel or MARC). You can select the collection to export there.'},
 generic:{name:'Other App / CSV',help:'Export your books as CSV from your app. Choose a file with a Title or Book Title column and, preferably, Author, ISBN, Format and Reading Status. Review the preview carefully.'}
};
function parseImportTable(text,delimiter=','){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else quoted=false}else field+=c}else if(c==='"'&&!field)quoted=true;else if(c===delimiter){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field=''}else field+=c}
 if(quoted)throw Error('Incomplete quoted field. Re-export the file.');row.push(field);if(row.some(v=>v.trim()))rows.push(row);
 const headers=(rows.shift()||[]).map(s=>s.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[^a-z0-9]/g,''));
 if(!headers.length||new Set(headers).size!==headers.length)throw Error('Missing or duplicate column names.');
 if(rows.length>25000||rows.some(r=>r.length!==headers.length))throw Error('File has inconsistent columns or exceeds 25,000 rows.');
 return {headers,rows:rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])))};
}
function importText(row,...keys){return keys.map(k=>String(row[k]||'').trim()).find(Boolean)||''}
function importedBook(row,o){
 const get=(...keys)=>importText(row,...keys),title=get('title','booktitle'),author=get('authors','author','primaryauthor','authorname','authorlf','authorfirstlast','authorlastfirst');
 if(!title||title.length>1000)return null;
 const raw=[get('isbn13'),get('isbn','isbnuid'),get('isbn10')].map(v=>cleanISBN(v)).find(validISBN);
 const format=grFormat(get('format','binding','media','bookformat','mediatype','physicaldescription'));
 const collection=get('collections').toLowerCase();const state=(get('readstatus','readingstatus','status','exclusiveshelf')||(/currently reading/.test(collection)?'reading':/read but unowned/.test(collection)?'read':/wishlist/.test(collection)?'to-read':'')).toLowerCase();
 const status= /^(read|finished|completed)$/.test(state)?'Finished':/^(currently.reading|reading|in.progress)$/.test(state)?'Reading':/^(did.not.finish|dnf|abandoned)$/.test(state)?'Did not finish':'Not started';
 const tbr=/^(to.read|tbr|unread|want.to.read)$/.test(state),rating=Number(get('starrating','rating','myrating'))||0;
 const pages=Number(get('pages','numberofpages','pagecount'))||0,added=grDate(get('dateadded','added','entrydate'));
 const b={title,author,isbn:raw?normISBN(raw):'',format,publisher:get('publisher','publication'),published:get('publicationdate','yearpublished','date','publicationyear'),pages:format!=='Audiobook'&&pages>0?pages:'',genre:get('genre','genres'),series:get('series'),owned:o.owned&&!!format,tbr,wishlist:o.source==='librarything'&&/wishlist/.test(collection),status,rating:o.ratings?Math.max(0,Math.min(5,Math.round(rating*4)/4)):0,notes:o.reviews?get('review','myreview','notes','comments'):'',readings:[],added:added?added+'T00:00:00.000Z':'',cover:''};
 if(o.history){const dates=get('datesread','lastdateread','dateread','finished','datefinished').match(/\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/g)||[];const finished=grDate(dates.at(-1));const started=grDate(get('datestarted','started'));if(finished)b.readings=[{started:started&&started<=finished?started:'',finished,note:''}]}
 return b;
}
function externalImportPlan(parsed,existing,o){
 const keys=parsed.headers;if(!keys.some(k=>['title','booktitle'].includes(k)))throw Error('No title column found. Select the correct export.');
 if(o.source==='storygraph'&&(!keys.includes('readstatus')||!keys.some(k=>['authors','author','authorlastfirst'].includes(k))))throw Error('Choose an original StoryGraph CSV with Author and Read Status columns.');
 if(o.source==='librarything'&&!keys.some(k=>['author','primaryauthor','authorlf','authorfirstlast','authorlastfirst','authors'].includes(k)))throw Error('Choose a LibraryThing tab-delimited export containing author information.');
 const stats={added:0,merged:0,skipped:0,conflicts:0,invalid:0,unknown:0},changes=[];
 const identity=b=>grIdentity({...b,author:String(b.author||'').replace(/^([^,]+),\s*([^,]+)$/, '$2 $1')});
 const seen=new Set(),byISBN=new Map(),byTitle=new Map(),ids=new Set();const index=b=>{ids.add(b.id);if(b.demo)return;const isbn=validISBN(cleanISBN(b.isbn||''))?normISBN(b.isbn):'';if(isbn)byISBN.set(isbn,[...(byISBN.get(isbn)||[]),b]);if(b.title&&b.author){const key=identity(b);byTitle.set(key,[...(byTitle.get(key)||[]),b])}};existing.forEach(index);
 for(const row of parsed.rows){
  const b=importedBook(row,o);if(!b){stats.invalid++;continue}if(o.scope==='read'&&b.status!=='Finished'||o.scope==='tbr'&&!b.tbr)continue;if(o.owned&&!b.format)stats.unknown++;
  const key=b.isbn||identity(b)+'|'+b.format;if(seen.has(key)){stats.skipped++;continue}seen.add(key);
  const candidates=[...new Set([...(b.isbn?byISBN.get(b.isbn)||[]:[]),...(b.author?(byTitle.get(identity(b))||[]).filter(x=>(!b.isbn||!x.isbn)&&(!b.format||!x.format||x.format===b.format)):[])])];
  if(candidates.length>1){stats.conflicts++;continue}
  if(candidates.length){stats.skipped++;continue}
  const id='external-'+o.source+'-'+encodeURIComponent(key).slice(0,600);if(ids.has(id)){stats.conflicts++;continue}
  b.id=id;index(b);changes.push({id,next:b});stats.added++;
 }
 return {stats,changes};
}
const pushCategories = {
 invitation: 'New Library Invitations',
 accepted: 'Accepted Library Invitations',
 revoked: 'Shared Library Access Changes',
 disconnected: 'Someone Leaves Your Library',
 bookAdded: 'Shared Book Additions',
 requiredUpdate: 'Required App Updates',
 readingGoal: 'Reading Goal Milestones',
 collectionGoal: 'Physical Collection Milestones',
 borrowedDue: 'Borrowed Book Due',
 wishlistMatch: 'Connected Library Wishlist Matches',
 loanRequest:'New Borrow Requests',
 loanChanged:'Borrowing and Lending Updates',
 loanDue:'Connected Loan Due Today',
 loanOverdue:'Connected Loan Overdue'
};
function alertPreference(values,kind,channel) {
 const key=channel==='email'?'email_'+kind:kind;
 if(typeof values[key]==='boolean')return values[key];
 return kind==='requiredUpdate';
}
const alertGroups={
 required:['Required App Updates','Required updates for your installed app.',['requiredUpdate']],
 connections:['Library Connections','Invitations, shared books and access changes.',['invitation','accepted','revoked','disconnected','bookAdded']],
 goals:['Goals & Milestones','Reading and physical collection achievements.',['readingGoal','collectionGoal']],
 lending:['Borrowing & Lending','Requests, changes, returns and due reminders.',['borrowedDue','loanRequest','loanChanged','loanDue','loanOverdue']],
 discovery:['Library Discovery','Wishlist matches in connected libraries.',['wishlistMatch']]
};
const defaults=()=>({ownershipGoal:1000,goals:{},libraryName:'Personal Library'})
function restore(data){
 if(data?.version!==1||!Array.isArray(data.books)||!data.books.every(b=>b&&typeof b.id==='string'&&b.id.length>0&&b.id.length<=1500&&!b.id.includes('/')&&b.id!=='.'&&b.id!=='..'&&!/^__.*__$/.test(b.id)&&typeof b.title==='string'&&(!b.readings||Array.isArray(b.readings))&&(!b.rating||Number.isInteger(Number(b.rating)*4)&&b.rating>=0.25&&b.rating<=5)&&new TextEncoder().encode(JSON.stringify(b)).length<=900000)||new Set(data.books.map(b=>b.id)).size!==data.books.length)throw Error('Invalid backup or oversized book record.');
 const prefs=data.settings||{};if(typeof prefs!=='object'||Array.isArray(prefs))throw Error('Invalid library preferences.');
 const restored={...defaults(),libraryName:typeof prefs.libraryName==='string'?prefs.libraryName.slice(0,100):defaults().libraryName,ownershipGoal:Math.max(1,Number(prefs.ownershipGoal)||1000),goals:Object.fromEntries(Object.entries(prefs.goals||{}).filter(([k,v])=>/^\d{4}$/.test(k)&&Number.isFinite(Number(v))&&Number(v)>0).map(([k,v])=>[k,Number(v)]))};
 for(const key of ['physicalGoalWidth','readingGoalWidth'])if(Object.hasOwn(prefs,key))restored[key]=100;
 for(const key of ['showReadingStreak','showLibraryMemories','trackReadingLog','homeAnnualChart','homeRollingChart','hideRecommendations','showHomeTiles','showHomeSliders'])if(typeof prefs[key]==='boolean')restored[key]=prefs[key];
 if(Array.isArray(prefs.homeTiles))restored.homeTiles=homeTileSelection(prefs,true);
 if(Array.isArray(prefs.homeRows))restored.homeRows=homeRowSelection(prefs,true);
 if(['cover','author','title'].includes(prefs.bookSliderDisplay))restored.bookSliderDisplay=prefs.bookSliderDisplay;
 if(Array.isArray(prefs.homeLayout))restored.homeLayout=prefs.homeLayout.filter(x=>typeof x?.key==='string'&&x.key.length<130).slice(0,200).map(x=>({key:x.key,column:[1,2,3].includes(x.column)?x.column:0}));
 if(Array.isArray(prefs.homeSummaryOrder))restored.homeSummaryOrder=[...new Set(prefs.homeSummaryOrder.filter(x=>['streak','physical','reading'].includes(x)))];
 if(typeof prefs.physicalGoalEnabled==='boolean')restored.physicalGoalEnabled=prefs.physicalGoalEnabled;if(typeof prefs.readingChallengeEnabled==='boolean')restored.readingChallengeEnabled=prefs.readingChallengeEnabled;
 if(typeof prefs.theme==='string'&&(Object.hasOwn(themes,prefs.theme)||prefs.theme==='Custom'))restored.theme=prefs.theme;
 if(Array.isArray(prefs.customTheme)&&prefs.customTheme.length===6&&prefs.customTheme.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)))restored.customTheme=prefs.customTheme;
 if(restored.theme==='Custom'&&!restored.customTheme)throw Error('Invalid custom theme in backup.');
return {settings:restored,books:data.books.map(withoutRetiredBookFields)}}
export {libraryCsv,parseGoodreadsCSV,grPlan,importSources,parseImportTable,externalImportPlan,pushCategories,alertGroups,alertPreference,restore,withoutRetiredBookFields}