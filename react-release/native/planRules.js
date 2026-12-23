import {today} from './model'
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function equalCanonical(a,b){const norm=x=>Array.isArray(x)?x.map(norm):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,norm(x[k])])):x;return equal(norm(a),norm(b))}
const freeMobileLimits=Object.freeze({
 books:25,savedIsbnScans:10,customCollections:1,virtualBookshelves:1,activeAnnualGoals:1,suggestedHealthFixes:1
});
const freeStarterThemes=['Classic','Lavender'];
const freeShelfMessage='Free includes one virtual bookshelf. You can rename it or move a book to it.';
const freeCollectionMessage='Free includes one custom collection. You can change its name or which books it contains.';
const premiumBookKeys=[
 'signaturePhoto','signatureType','signedBy','signedDate','signingEvent','signatureNotes',
 'insuranceDocuments','valuationHistory','retailValue','retailSource','retailDate','marketValue',
 'replacementValue','replacementQuote','valuationSource','valuationDate','valuationNotes',
 'boxedSet','matchingLinks','lendable','copyMemories'
];
const premiumPreferenceKeys=['seriesSets','homeTiles','homeRows','hideRecommendations','showHomeTiles','showHomeSliders','bookSliderDisplay','customTheme','ownershipGoal',
 'physicalGoalEnabled','readingChallengeEnabled','physicalGoalWidth','readingGoalWidth','showReadingStreak','showLibraryMemories','trackReadingLog','homeAnnualChart','homeRollingChart','homeSummaryOrder','homeLayout','metadataDismissals'];
function freeBookView(original){
 const book={...original};
 for(const key of premiumBookKeys)delete book[key];
 return book;
}
function keepPremiumBookFields(book,prior){
 for(const key of premiumBookKeys){
  if(prior&&Object.hasOwn(prior,key))book[key]=prior[key];
  else delete book[key];
 }
}
function freeShelfNames(state){
 // The editor can assign a shelf without ever opening Manage Shelves.
 return new Set([...(state.settings.virtualShelves||[]),...(state.settings.virtualShelfLayouts||[]).map(x=>x.name),
  ...state.books.map(b=>b.shelf)].filter(Boolean));
}
function checkFreeOrganization(before,next){
 const old=before.settings,prefs=next.settings;
 const collections=prefs.customCollections||[];
 if(!Array.isArray(collections)||collections.length>freeMobileLimits.customCollections&&
    !equalCanonical(collections,old.customCollections))throw Error(freeCollectionMessage);
 const shelves=freeShelfNames(next),prior=freeShelfNames(before);
 const after=new Map(next.books.map(b=>[b.id,b]));
 if(shelves.size>freeMobileLimits.virtualBookshelves){
  // A cached monthly library can have other previous locations. They may
  // survive an unrelated edit, but cannot be used as additional destinations.
  const active=[...prior][0],destination=[...shelves][0];
  const original=new Map(before.books.map(b=>[b.id,b.shelf]));
  const renamed=active!==destination&&!shelves.has(active)&&!prior.has(destination);
  if(prior.size<=freeMobileLimits.virtualBookshelves||
     [...shelves].some(name=>!prior.has(name)&&!(renamed&&name===destination))||
     active!==destination&&!renamed||
     next.books.some(b=>b.shelf&&b.shelf!==destination&&b.shelf!==original.get(b.id)))throw Error(freeShelfMessage);
 }
 const moved=before.books.filter(b=>after.has(b.id)&&(b.shelf||'')!==(after.get(b.id).shelf||''));
 if(moved.length>1){
  // Renaming one shelf rewrites its name on every assigned book. Never
  // mistake a bulk assignment to or from Unassigned for a rename.
  const from=moved[0].shelf,to=after.get(moved[0].id).shelf;
  const rename=from&&to&&!shelves.has(from)&&!prior.has(to)&&moved.every(b=>b.shelf===from&&after.get(b.id).shelf===to);
  if(!rename)throw Error('Moving multiple books at once requires Premium.');
 }
 // Past years are preserved, including across New Year. Only the current
 // calendar year's target can be changed from Free.
 const current=String(new Date().getFullYear());
 for(const year of new Set([...Object.keys(old.goals||{}),...Object.keys(prefs.goals||{})])){
  const value=prefs.goals?.[year];
  if(old.goals?.[year]===value)continue;
  if(year!==current||value!==undefined&&(!Number.isInteger(value)||value<1||value>10000))
   throw Error('Free includes one annual reading goal for the current year.');
 }
}
function checkFreeChanges(before,next){
 checkFreeBooks(next.books);
 checkFreeOrganization(before,next);
 const prefs=next.settings;
 if(prefs.theme!==before.settings.theme&&!freeStarterThemes.includes(prefs.theme))throw Error('Choose a starter theme.');
 for(const key of premiumPreferenceKeys)if(!equalCanonical(prefs[key],before.settings[key]))throw Error('This setting requires Premium.');
 const existing=new Map(before.books.map(b=>[b.id,b]));
 for(const book of next.books){
  const old=existing.get(book.id);
  for(const key of premiumBookKeys)if(!equalCanonical(old?.[key],book[key]))throw Error('This book feature requires Premium.');
  const readings=book.readings||[],prior=old?.readings||[];
  if(equalCanonical(readings,prior))continue;
  if(!Array.isArray(readings)||!Array.isArray(prior))throw Error('Invalid reading dates.');
  const last=readings.at(-1),previous=prior.at(-1);
  if(!last&&previous&&Object.keys(previous).some(k=>!['started','finished'].includes(k))||
    readings.length>Math.max(1,prior.length)||
    !equalCanonical(readings.slice(0,-1),prior.slice(0,-1))||prior.length>1&&readings.length!==prior.length||
    last&&(!equalCanonical({...last,started:'',finished:''},{...(previous||{}),started:'',finished:''})||
     [last.started,last.finished].some(v=>v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v>today()))||
     last.started&&last.finished&&last.started>last.finished))throw Error('Reading session history requires Premium.');
 }
}
const freeBookLimitMessage='Your Free library holds 25 books. You can still edit existing books. Remove a book to add another.';
const billingNames={monthly:'Monthly Premium',annual:'Annual Premium',lifetime:'Lifetime Premium'};
function validArchive(archive){
 return ['monthly','annual'].includes(archive?.plan)&&Number.isSafeInteger(archive.endedAtMs)&&archive.endedAtMs>0;
}
function sameArchive(a,b){
 return !a&&!b||validArchive(a)&&a.plan===b?.plan&&a.endedAtMs===b.endedAtMs;
}
function freeScanCount(value){
 if(!Number.isSafeInteger(value)||value<0||value>freeMobileLimits.savedIsbnScans)throw Error('Unable to confirm your free scan count.');
 return value;
}
function checkFreeBooks(rows){
 if(rows.length>freeMobileLimits.books)throw Error(freeBookLimitMessage);
 if(rows.some(b=>!b?.id)||new Set(rows.map(b=>b.id)).size!==rows.length)throw Error('Invalid book identifier.');
}
function recordLocalChanges(state,next){
 const previous=new Map(state.books.map(b=>[b.id,b]));
 const changes=new Map((state.localChanges||[]).map(x=>[x.id,x]));
 const empty=v=>v===undefined||v===null||v===''||v===false||v===0||Array.isArray(v)&&!v.length;
 return next.books.flatMap(book=>{
  const before=previous.get(book.id),prior=changes.get(book.id);
  if(!before||prior?.created)return [{id:book.id,created:true}];
  const keys=new Set(prior?.keys||[]);keys.delete('priority');keys.delete('condition');
  for(const key of transferFields){
   const a=before[key],b=book[key];
   if(!equalCanonical(a,b)&&!(empty(a)&&empty(b))&&!(key==='status'&&!a&&b==='Not started'))keys.add(key);
  }
  return keys.size?[{id:book.id,keys:[...keys]}]:[];
 });
}
const transferFields=[
 'title','author','isbn','noISBN','format','owned','wishlist','tbr','bookClub','borrowed',
 'borrowedSource','returnDueDate','returnDueZone','genre','genres','publisher','published',
 'pages','series','volume','edition','language','acquired','signed','firstEdition',
 'arc','cover','coverX','coverY','coverZoom','catalogCoverFrame','shelf','price',
 'currentPage','status','rating','readings','quotes','notes','digitalPlatform','asin','asinEdition','narrator','durationMinutes','listeningMinutes','listeningPercent'
];
export {freeShelfNames,transferFields,equalCanonical,premiumBookKeys,recordLocalChanges,checkFreeBooks,freeMobileLimits,freeStarterThemes,freeBookView,keepPremiumBookFields,checkFreeChanges,freeScanCount,validArchive,sameArchive,billingNames}