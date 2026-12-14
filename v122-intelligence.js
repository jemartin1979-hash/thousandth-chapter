/* v1.22.0 Collection Intelligence — candidate; no remote mutations. */
'use strict';
(function(){
 if(typeof window.addEventListener==='function')window.addEventListener('resize',()=>{if(typeof fitRankNames==='function')fitRankNames(document)});
 const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const amount=n=>Number(n||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
 const inboxKey=()=>{const uid=typeof cloudUser!=='undefined'?cloudUser?.uid:'';return uid?'ttc-inbox-v122-'+uid:''};
 const readInbox=()=>{try{const k=inboxKey();if(!k)return [];const v=JSON.parse(localStorage.getItem(k)||'[]');return Array.isArray(v)?v.filter(x=>x&&typeof x.kind==='string'&&typeof x.at==='number'&&Date.now()-x.at<90*86400000).slice(0,100):[]}catch{return []}};
 const writeInbox=rows=>{try{const k=inboxKey();if(k)localStorage.setItem(k,JSON.stringify(rows.slice(0,100)))}catch{}};
 const recordNotification=(value,body='')=>{
  if(!inboxKey())return;
  const input=typeof value==='string'?{kind:value}:value||{},allowed=['adminAnnouncement','requiredUpdate','testerRequest','borrowedDue','readingGoal','collectionGoal','invitation','accepted','revoked','disconnected','bookAdded','wishlistMatch','loanRequest','loanChanged','loanDue','loanOverdue','test'];
  const kind=allowed.includes(input.kind)?input.kind:'general';
  if(input.recipientUid&&input.recipientUid!==cloudUser?.uid)return;
  const data={kind};for(const k of ['connectionId','bookId','loanId','recipientUid'])if(typeof input[k]==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(input[k]))data[k]=input[k];
  if(['borrowing','lending'].includes(input.direction))data.direction=input.direction;
  if(kind==='adminAnnouncement'){
   if(!data.recipientUid||!['backup','home','account','library','goals'].includes(input.destination))return;
   data.destination=input.destination;if(typeof input.title==='string')data.title=input.title.trim().slice(0,70);
  }
  const text=typeof body==='string'?body.slice(0,360):'';
  const prior=readInbox();if(prior.some(n=>n.kind===kind&&n.body===text&&JSON.stringify(n.data)===JSON.stringify(data)&&Date.now()-n.at<15000))return;
  writeInbox([{id:String(Date.now())+'-'+Math.random().toString(36).slice(2),kind,data,body:text,at:Date.now(),read:false},...prior]);
 };
 const inboxLabel=kind=>({'adminAnnouncement':'TTC Announcement','requiredUpdate':'Required App Update','testerRequest':'New Tester Alert','borrowedDue':'Borrowing Reminder','readingGoal':'Reading Goal','collectionGoal':'Collection Goal','invitation':'Library Invitation','accepted':'Invitation Accepted','revoked':'Library Access Revoked','disconnected':'Library Disconnected','bookAdded':'Book Added To Shared Library','wishlistMatch':'Wishlist Match','loanRequest':'Borrowing Request','loanChanged':'Loan Update','loanDue':'Loan Due','loanOverdue':'Overdue Loan','test':'Test Notification'})[kind]||'App Notification';

 const own=()=>typeof books!=='undefined'?books.filter(b=>!b.sourceId):[];
 const numeric=v=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=0;
 const name=b=>String(b.title||'Untitled')+(b.author?' — '+b.author:'');
 const id=b=>String(b.id||'');
 const isOwned=b=>b.owned===true&&!b.borrowed;
 const titles=a=>a.map(b=>safe(name(b))).join('; ');
 function canonicalISBN(raw){
  const clean=String(raw||'').replace(/[^0-9X]/gi,'').toUpperCase();
  if(/^97[89][0-9]{10}$/.test(clean)){
   const sum=[...clean].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);
   return sum%10===0?clean:'';
  }
  if(/^[0-9]{9}[0-9X]$/.test(clean)){
   const sum=[...clean].reduce((n,c,i)=>n+(c==='X'?10:Number(c))*(10-i),0);
   if(sum%11!==0)return '';
   const stem='978'+clean.slice(0,9),sum13=[...stem].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);
   return stem+String((10-sum13%10)%10);
  }
  return '';
 }
 const dupReviewStorage=()=>{const uid=typeof cloudUser!=='undefined'?cloudUser?.uid:'';return uid?'ttc-duplicate-reviews-v122-'+uid:''};
 const dupGroupId=group=>group.map(b=>id(b)).sort().join('|');
 function duplicateReviews(){try{const key=dupReviewStorage();if(!key)return {};const data=JSON.parse(localStorage.getItem(key)||'{}');return data&&typeof data==='object'&&!Array.isArray(data)?data:{}}catch{return {}}}
 function setDuplicateReviewed(group,reviewed){const key=dupReviewStorage();if(!key)return;const data=duplicateReviews(),id=dupGroupId(group);if(reviewed)data[id]=Date.now();else delete data[id];const entries=Object.entries(data).filter(([,v])=>typeof v==='number'&&Date.now()-v<365*86400000).slice(-300);try{localStorage.setItem(key,JSON.stringify(Object.fromEntries(entries)))}catch{}}

 function missingReplacementBooks(rows){return rows.filter(b=>isOwned(b)&&(typeof media==='function'?media(b)==='physical':!/audio|ebook/i.test(b.format||''))&&!numeric(b.replacementValue))}
 function csvCell(value){let s=String(value??'').replace(/^[\s]*[=+@-]/,v=>"'"+v);return '"'+s.replace(/"/g,'""')+'"'}
 function exportMissingReplacement(){
  if(typeof cloudUser==='undefined'||!cloudUser?.uid)return;
  const missing=missingReplacementBooks(own());
  if(!missing.length)return alert('All owned physical books already have a replacement estimate.');
  const cols=['Title','Author','ISBN','Edition','Signed','Purchase Price','Retail Value','Replacement Estimate','Valuation Source'];
  const rows=missing.map(b=>[b.title,b.author,b.isbn,b.edition,b.signed?'Yes':'No',b.price,b.retailValue,'',b.valuationSource]);
  const csv=[cols,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n');
  if(typeof downloadFile==='function')downloadFile('replacement-estimates-to-review.csv',csv,'text/csv');
  else alert('Export is unavailable in this version of the app.');
 }
 function dups(a){
  const groups=[],parent=new Map(a.map(b=>[id(b),id(b)]));
  const root=k=>{while(parent.get(k)!==k)k=parent.get(k);return k};
  const unite=(x,y)=>{x=root(x);y=root(y);if(x!==y)parent.set(y,x)};
  const byIdentifier=new Map(),byWork=new Map();
  for(const b of a){
   const isbn13=canonicalISBN(b.isbn);
   const asin=String(b.asin||'').trim().toUpperCase();
   const key=isbn13?'isbn:'+isbn13: /^[A-Z0-9]{10}$/.test(asin)?'asin:'+asin:'';
   const work=norm(b.title)+'|'+norm(b.author)+'|'+norm(b.edition)+'|'+norm(b.format);
   for(const [map,k] of [[byIdentifier,key],[byWork,norm(b.title)&&norm(b.author)?work:'']]){
    if(!k)continue;if(map.has(k))unite(id(b),map.get(k));else map.set(k,id(b));
   }
  }
  const buckets=new Map();for(const b of a){const k=root(id(b));if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(b)}
  for(const v of buckets.values())if(v.length>1)groups.push(v);
  return groups.sort((a,b)=>b.length-a.length);
 }
 function seriesGroups(a){
  const map=new Map();for(const b of a){const k=norm(b.series);if(!k)continue;let g=map.get(k);if(!g){g={label:b.series,books:[]};map.set(k,g)}g.books.push(b)}
  return [...map.values()].sort((a,b)=>a.label.localeCompare(b.label));
 }
 // Provider candidates are read-only suggestions; no catalog writes or inferred complete lists.
 function seriesCandidates(group,volumes,library){
  const names=new Set(group.books.map(b=>norm(b.author)).filter(Boolean)),label=norm(group.label);
  const owned=library.filter(isOwned),works=new Map();
  for(const item of volumes){
   const v=item?.volumeInfo||{},author=(v.authors||[]).join(', '),title=String(v.title||'').trim();
   const metadata=v.seriesInfo?.bookSeries||[];
   if(!title||!names.has(norm(author))||!Array.isArray(metadata)||!metadata.some(m=>norm(m.seriesName)===label))continue;
   const isbn=(v.industryIdentifiers||[]).map(x=>canonicalISBN(x.identifier)).find(Boolean)||'';
   const key=norm(title)+'|'+norm(author);
   if(!works.has(key))works.set(key,{title,author,isbns:new Set(),volume:String(v.seriesInfo?.bookDisplayNumber||'')});
   if(isbn)works.get(key).isbns.add(isbn);
  }
  return [...works.values()].map(w=>({title:w.title,author:w.author,volume:w.volume,owned:owned.some(b=>w.isbns.has(canonicalISBN(b.isbn))||norm(b.title)===norm(w.title)&&norm(b.author)===norm(w.author))})).sort((a,b)=>a.title.localeCompare(b.title));
 }
 async function discoverSeries(group,fetcher){
  const authors=[...new Set(group.books.map(b=>String(b.author||'').trim()).filter(Boolean))];
  if(authors.length!==1)return {rows:[],limited:true,message:'Review the series assignments first: this series has missing or multiple author names.'};
  const phrase=x=>'"'+x.replace(/["\\]/g,' ').trim()+'"';
  const q=phrase(group.label)+' inauthor:'+phrase(authors[0]);
  let items=[],limited=false;
  for(let offset=0;offset<120;offset+=40){
   try{
    const data=await fetcher('https://www.googleapis.com/books/v1/volumes?q='+encodeURIComponent(q)+'&maxResults=40&startIndex='+offset);
    const page=Array.isArray(data.items)?data.items:[];items.push(...page);
    if(page.length<40||Number.isFinite(data.totalItems)&&offset+page.length>=data.totalItems)break;
    if(offset===80)limited=true;
   }catch(e){if(!items.length)throw e;limited=true;break}
  }
  return {rows:seriesCandidates(group,items,own()),limited,message:''};
 }
 const readingTag=b=>typeof compactReadingBadge==='function'?compactReadingBadge(b):'';
 function card(b){return '<button type="button" class="v122-book" data-v122-book="'+safe(id(b))+'">'+(b.cover&&/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(b.cover)?'<img src="'+safe(b.cover)+'" loading="lazy" alt="">':'<span aria-hidden="true">▤</span>')+'<span><strong>'+safe(b.title||'Untitled')+'</strong><small>'+safe(b.author||'')+'</small>'+readingTag(b)+'</span></button>'}
 function shelfCard(b){
  const image=b.cover&&/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(b.cover)?'<img src="'+safe(b.cover)+'" alt="" loading="lazy">':'<span class="v122-shelf-fallback" aria-hidden="true">▤</span>';
  return '<button type="button" class="v122-shelf-book" data-v122-book="'+safe(id(b))+'">'+image+'<strong>'+safe(b.title||'Untitled')+'</strong><small>'+safe(b.author||'')+'</small>'+readingTag(b)+'</button>';
 }
 function tabs(){return '<div class="v122-tabs" role="tablist">'+[['overview','Insights'],['duplicates','Duplicates'],['series','Series'],['shelves','Bookshelves'],['valuation','Valuation'],['catalog','Catalog Health'],['notifications','Notifications'],['drafts','Offline Drafts']].map(([k,v])=>'<button type="button" data-v122-tab="'+k+'">'+v+'</button>').join('')+'</div>'}
 function stat(label,value){return '<div class="v122-stat"><strong>'+safe(value)+'</strong><small>'+safe(label)+'</small></div>'}
 function authorEntries(value){return [...new Map(String(value||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>[norm(x),x])).values()]}
 function frequency(items){const m=new Map();for(const s of items.filter(Boolean)){const key=String(s);m.set(key,(m.get(key)||0)+1)}return [...m].sort((a,b)=>b[1]-a[1])}
 function renderBody(kind,a,options={}){
  const owned=a.filter(isOwned),p=owned.filter(b=>typeof media==='function'?media(b)==='physical':!/audio|ebook/i.test(b.format||''));
  if(kind==='overview'){
   const done=a.filter(b=>b.status==='Finished'),ratings=done.filter(b=>Number(b.rating)>0),genres=frequency(owned.flatMap(b=>typeof genreLabels==='function'?genreLabels(b):[b.genre||'Uncategorized']));
   const entries=a.flatMap(b=>(b.readings||[]).filter(r=>r&&r.finished).map(r=>({book:b,finished:String(r.finished)})));
   const byYear=frequency(entries.map(x=>x.finished.slice(0,4)).filter(x=>/^\d{4}$/.test(x)));
   const byMonth=frequency(entries.map(x=>x.finished.slice(0,7)).filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x))).sort((x,y)=>x[0].localeCompare(y[0]));
   const additions=frequency(a.map(b=>String(b.added||'').slice(0,7)).filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x))).sort((x,y)=>x[0].localeCompare(y[0]));
   const configured=typeof settings!=='undefined'&&Array.isArray(settings.seriesSets)?settings.seriesSets:[];
   const completed=configured.filter(set=>set?.contentsConfirmed===true&&Array.isArray(set.members)&&set.members.length>0&&set.members.every(m=>a.some(b=>b.id===m.bookId&&isOwned(b)))).length;
   const ordered=frequency(owned.flatMap(b=>authorEntries(b.author)));
   const first=p.filter(b=>b.firstEdition),signed=p.filter(b=>b.signed);
   return '<div class="v122-stats">'+stat('Owned Books',owned.length)+stat('Physical Books',p.length)+stat('Digital Books',owned.length-p.length)+stat('Wishlist',a.filter(b=>b.wishlist).length)+stat('To Be Read',a.filter(b=>b.tbr).length)+stat('Signed Copies',signed.length)+stat('First Editions',first.length)+stat('Authors',new Set(owned.flatMap(b=>authorEntries(b.author)).map(norm).filter(Boolean)).size)+stat('Finished Books',done.length)+stat('Average Rating',ratings.length?(ratings.reduce((t,b)=>t+Number(b.rating),0)/ratings.length).toFixed(2):'—')+stat('Tracked Series',seriesGroups(owned).length)+stat('Complete Sets',completed)+'</div>'+
    rankedSection('ins-genres','Genres','Genres',genres)+rankedSection('ins-authors','Most Collected Authors','Authors',ordered)+
    rankedSection('ins-years','Reading By Year','Years',byYear)+rankedSection('ins-months','Reading Sessions By Month','Months',byMonth)+
    rankedSection('ins-added','Books Added By Month','Months',additions);
  }
  if(kind==='duplicates'){
   const groups=dups(a),marked=duplicateReviews(),unreviewed=groups.filter(g=>!marked[dupGroupId(g)]),reviewed=groups.filter(g=>marked[dupGroupId(g)]);
   const groupMarkup=(g,i,acknowledged)=>'<section class="v122-group"><h3>'+(acknowledged?'Reviewed Copies ':'Possible Match ')+(i+1)+' · '+g.length+' Records</h3>'+g.map(card).join('')+'<p><button type="button" class="secondary" '+(acknowledged?'':'data-confirm-action')+' data-v122-dup="'+safe(dupGroupId(g))+'">'+(acknowledged?'Reopen Review':'Mark As Intentional Copies')+'</button></p></section>';
   return '<h3>Needs Review · '+unreviewed.length+'</h3>'+(unreviewed.map((g,i)=>groupMarkup(g,i,false)).join('')||'<p>No unreviewed duplicate groups.</p>')+'<h3>Reviewed Intentional Copies · '+reviewed.length+'</h3>'+reviewed.map((g,i)=>groupMarkup(g,i,true)).join('');
  }
  if(kind==='series'){
   const configured=typeof settings!=='undefined'&&Array.isArray(settings.seriesSets)?settings.seriesSets.filter(x=>x&&Array.isArray(x.members)&&typeof x.name==='string'):[];
   const grouped=seriesGroups(a),catalog=new Map(a.map(b=>[id(b),b]));
   const sets=configured.map(set=>{
    const members=set.members||[],found=members.filter(m=>{const b=catalog.get(String(m.bookId||''));return b&&isOwned(b)}),missing=members.filter(m=>{const b=catalog.get(String(m.bookId||''));return !b||!isOwned(b)});
    const verified=set.contentsConfirmed===true;
    const isBox=set.kind==='box'||set.kind==='boxed'||set.kind==='boxedSet';
    return '<section class="v122-group"><h3>'+safe(set.name)+' · '+(isBox?'Boxed Set':'Series')+'</h3><p>'+found.length+' Of '+members.length+' Known Books Owned · '+(verified?(missing.length?'Incomplete':'Complete'):'Contents Not Confirmed')+'</p>'+(missing.length?'<p><strong>Missing Known Members:</strong> '+safe(missing.map(m=>m.title||m.name||'Untitled Member').join(' · '))+'</p>':'')+(set.isbn?'<p class="muted">Container ISBN: '+safe(set.isbn)+' · The container does not add another owned book.</p>':'')+'</section>';
   }).join('');
   const groups=grouped.map(g=>{
    const volumes=[...new Set(g.books.map(b=>Number(b.volume)).filter(n=>Number.isInteger(n)&&n>0))];
    const min=Math.min(...volumes),max=Math.max(...volumes);
    const holes=volumes.length&&max-min<=100?Array.from({length:max-min+1},(_,i)=>min+i).filter(n=>!volumes.includes(n)):[];
    const dated=g.books.map(b=>Date.parse(b.added||'')).filter(Number.isFinite).sort((a,b)=>a-b);
    const cluster=g.books.length>=5&&dated.length>=5&&dated.at(-1)-dated[0]<=24*3600000;
    return '<section class="v122-group"><h3>'+safe(g.label)+'</h3><p>'+g.books.filter(isOwned).length+' Owned · '+g.books.length+' Catalog Entries'+(holes.length?' · Unrecorded Positions Between Known Volumes: '+holes.join(', '):'')+'</p>'+(cluster?'<p class="muted">Several books were cataloged with this same series name within one day. Check these assignments if you experienced a series-name carryover.</p>':'')+'<div class="series-discovery"><button type="button" class="secondary" data-v125-discover-series="'+safe(norm(g.label))+'">Find Other Books In Series</button><div data-series-results role="status"></div></div>'+g.books.map(b=>'<div class="v122-series-book">'+card(b)+'<button type="button" class="secondary" data-v122-edit-series="'+safe(id(b))+'">Edit Series Assignment</button></div>').join('')+'</section>';
   }).join('');
   return '<p class="muted">Series and box-set containers are organizational records only. Completeness can be confirmed only against an explicitly verified member checklist. A gap between known volume numbers does not prove a missing book.</p><p><button type="button" class="secondary" data-v122-series-manager>Open Series &amp; Boxed Sets Manager</button> <button type="button" class="secondary" data-v122-cleanup>Review Series Assignments</button></p><h3>Managed Sets</h3>'+(sets||'<p>No managed sets yet.</p>')+'<h3>Series Metadata Review</h3>'+(groups||'<p>No series metadata on cataloged books.</p>');
  }
  if(kind==='shelves'){
   const sort=['title','author','series','recent'].includes(options.shelfSort)?options.shelfSort:'title';
   const view=options.shelfView==='list'?'list':'covers';
   const grouped=frequency(p.map(b=>b.shelf||'Unassigned'));
   const sortRecords=rows=>rows.sort((x,y)=>sort==='recent'?String(y.added||'').localeCompare(String(x.added||'')):String(x[sort]||'').localeCompare(String(y[sort]||'')));
   const toolbar='<div class="v122-shelf-tools"><label>View <select data-v122-shelf-view aria-label="Bookshelf View"><option value="covers" '+(view==='covers'?'selected':'')+'>Book Covers</option><option value="list" '+(view==='list'?'selected':'')+'>List</option></select></label><label>Sort Books <select data-v122-shelf-sort aria-label="Bookshelf Sort"><option value="title" '+(sort==='title'?'selected':'')+'>Title</option><option value="author" '+(sort==='author'?'selected':'')+'>Author</option><option value="series" '+(sort==='series'?'selected':'')+'>Series</option><option value="recent" '+(sort==='recent'?'selected':'')+'>Recently Added</option></select></label></div>';
   return '<button type="button" class="secondary" onclick="openOrganization(\'shelves\')">Open Virtual Bookshelf</button>'+toolbar+grouped.map(([label,n])=>'<section class="v122-group"><h3>'+safe(label)+' · '+n+'</h3><div class="'+(view==='covers'?'v122-shelf':'v122-shelf-list')+'">'+sortRecords(p.filter(b=>(b.shelf||'Unassigned')===label)).map(view==='covers'?shelfCard:card).join('')+'</div></section>').join('');
  }
  if(kind==='valuation'){
   const valued=p.filter(b=>numeric(b.replacementValue)),missing=p.filter(b=>!numeric(b.replacementValue)),price=p.filter(b=>numeric(b.price)),market=p.filter(b=>numeric(b.marketValue));
   return '<div class="v122-stats">'+stat('Replacement Total',amount(valued.reduce((t,b)=>t+Number(b.replacementValue),0)))+stat('Purchase Total',amount(price.reduce((t,b)=>t+Number(b.price),0)))+stat('Market Estimates',amount(market.reduce((t,b)=>t+Number(b.marketValue),0)))+stat('Needs Estimate',missing.length)+'</div>'+(missing.length?'<p><button type="button" class="secondary" data-v122-valuation-export>Export Missing Estimates (CSV)</button> <button type="button" class="secondary" data-v122-batch>Review Up To Five Quotes</button></p>':'')+'<p class="muted">Missing values are excluded. Replacement, purchase and market values are distinct estimates, not guaranteed sale prices.</p><h3>Books Without Replacement Estimates</h3>'+(missing.length?missing.slice(0,150).map(card).join(''):'<p>All owned physical books have an estimate.</p>')+(missing.length>150?'<p>Showing first 150 of '+missing.length+'.</p>':'');
  }
  if(kind==='drafts')return '<p class="muted">Offline drafts are private to this device and signed-in account. They never overwrite cloud data without a review.</p><p><button type="button" class="secondary" data-v122-open-drafts>Open Offline Book Drafts</button></p>';
  if(kind==='notifications'){const messages=readInbox();return '<p class="muted">Notifications Received On This Device. Select An Entry To Open Its Related Record.</p><div class="v122-notification-actions"><button type="button" data-v122-read data-confirm-action>Mark All As Read</button><button type="button" data-v122-clear data-destructive-action>Clear History</button></div>'+(messages.length?messages.map(n=>'<button type="button" class="v122-group v122-notification-entry" data-v122-notification="'+safe(n.id)+'"><strong>'+safe(inboxLabel(n.kind))+'</strong><small>'+safe(n.body||'')+'</small><small>'+safe(new Date(n.at).toLocaleString())+(n.read?'':' · Unread')+'</small></button>').join(''):'<p>No notifications recorded on this device.</p>')}
  const missingFormat=a.filter(b=>!hasBookFormat(b)),missingCover=a.filter(b=>!b.cover),missingISBN=a.filter(b=>!String(b.isbn??'').trim()&&isbnAuditApplies(b)),missingAuthor=a.filter(b=>!b.author),unassigned=a.filter(b=>!b.genre);
  return '<div class="v122-stats">'+stat('Missing Covers',missingCover.length)+stat('Missing ISBN',missingISBN.length)+stat('Missing Authors',missingAuthor.length)+stat('Missing Genres',unassigned.length)+stat('Missing Format',missingFormat.length)+'</div><p class="muted">Missing values may be appropriate for some editions. This view never edits existing records automatically.</p><h3>Books Needing Review</h3>'+[...new Set([...missingFormat,...missingCover,...missingISBN,...missingAuthor,...unassigned])].slice(0,100).map(card).join('');
 }
 function bars(items){if(!items.length)return '<p>No recorded information yet.</p>';const peak=items[0][1]||1;return '<div class="v122-bars">'+items.map(([k,n])=>'<div class="v122-bar"><span>'+safe(k)+'</span><div><i style="width:'+Math.round(n/peak*100)+'%"></i></div><b>'+n+'</b></div>').join('')+'</div>'}

 function openSeriesCleanup(){
  const owner=typeof cloudUser!=='undefined'?cloudUser?.uid:'';
  if(!owner)return;
  const entries=own().filter(b=>String(b.series||'').trim()).slice(0,200);
  const dialog=document.getElementById('modal');if(!dialog)return;
  if(dialog.open)dialog.close();
  dialog.classList.add('v122-modal');
  dialog.innerHTML='<div class="row spread"><h2>Correct Series Assignments</h2><button type="button" class="secondary" data-close>Close</button></div><p class="muted">Select books and enter their correct series name. Leave the corrected field empty to clear an assignment. Nothing changes until you preview, download a backup, and confirm.</p><div class="v122-cleanup-items">'+entries.map(b=>'<div class="v122-cleanup-item"><label><input type="checkbox" data-id="'+safe(id(b))+'"> '+safe(b.title||'Untitled')+'</label><input data-value="'+safe(id(b))+'" value="'+safe(b.series)+'" maxlength="150" aria-label="Correct Series For '+safe(b.title)+'"></div>').join('')+'</div><button type="button" class="secondary" data-preview>Preview Changes</button><div data-summary role="status"></div><div data-commit hidden><button type="button" class="secondary" data-backup>Download Original Records</button><label class="check"><input type="checkbox" data-ack> I Saved My Backup</label><button type="button" data-confirm-action data-apply disabled>Apply Changes</button></div><div data-undo></div>';
  dialog.showModal();
  const summary=dialog.querySelector('[data-summary]'),controls=dialog.querySelector('[data-commit]'),ack=dialog.querySelector('[data-ack]'),apply=dialog.querySelector('[data-apply]');
  const online=()=>cloudUser?.uid===owner&&cloudReady&&!cloudBusy&&!offlineCached&&navigator.onLine!==false&&(!pendingAdds||!pendingAdds.length);
  let proposal=null,undo=null;
  const selected=()=>[...dialog.querySelectorAll('input[data-id]:checked')].map(el=>{
   const b=books.find(x=>id(x)===el.dataset.id),input=[...dialog.querySelectorAll('[data-value]')].find(x=>x.dataset.value===el.dataset.id);
   return b&&input?{id:b.id,original:b,from:b.series||'',to:input.value.trim()}:null;
  }).filter(x=>x&&x.from!==x.to);
  const invalidate=()=>{proposal=null;controls.hidden=true;apply.disabled=true;ack.checked=false;summary.textContent='Preview again to apply any changes.'};
  dialog.querySelectorAll('input[data-id],input[data-value]').forEach(el=>el.addEventListener('change',invalidate));
  dialog.querySelector('[data-close]').onclick=()=>{dialog.close();dialog.classList.remove('v122-modal')};
  dialog.querySelector('[data-preview]').onclick=()=>{
   if(!online())return alert('Sign in and finish synchronizing before correcting series.');
   const changes=selected();
   if(!changes.length||changes.length>100)return alert('Select 1–100 books and change their series names.');
   if(changes.some(x=>typeof linkedSets==='function'&&linkedSets(x.id).length))return alert('Linked books must be corrected through the Series & Boxed Sets manager.');
   proposal=changes;controls.hidden=false;ack.checked=false;apply.disabled=true;
   summary.innerHTML='<h3>Preview · '+changes.length+' Books</h3><ul>'+changes.map(x=>'<li>'+safe(x.original.title)+': '+safe(x.from||'(None)')+' → '+safe(x.to||'(None)')+'</li>').join('')+'</ul>';
  };
  dialog.querySelector('[data-backup]').onclick=()=>{
   if(!proposal||typeof downloadFile!=='function')return alert('The backup export is not available; do not apply changes.');
   downloadFile('series-assignment-backup.json',JSON.stringify({format:'ttc-series-backup-v1',records:proposal.map(x=>x.original)},null,2),'application/json');
  };
  ack.onchange=()=>{apply.disabled=!ack.checked||!proposal};
  apply.onclick=async()=>{
   if(!proposal||!ack.checked||!online())return;
   const current=selected();
   if(JSON.stringify(current.map(x=>[x.id,x.from,x.to]))!==JSON.stringify(proposal.map(x=>[x.id,x.from,x.to])))return alert('Changes differ from the preview. Preview again.');
   if(proposal.some(x=>books.find(b=>id(b)===x.id)!==x.original))return alert('Your library changed. Reopen the correction tool.');
   if(!confirm('Save these '+proposal.length+' reviewed series corrections?'))return;
   const previous=books,changes=new Map(proposal.map(x=>[x.id,x.to]));
   books=books.map(b=>changes.has(id(b))?{...b,series:changes.get(id(b))}:b);
   apply.disabled=true;
   if(!await commit({refreshView:false})){books=previous;apply.disabled=false;return}
   undo=proposal.map(x=>({id:x.id,from:x.from,to:x.to}));controls.hidden=true;summary.textContent=undo.length+' series corrections saved.';
   const target=dialog.querySelector('[data-undo]');target.innerHTML='<button type="button" class="secondary" data-revert>Undo This Batch</button>';
   target.querySelector('[data-revert]').onclick=async()=>{
    if(!undo||!online()||undo.some(x=>books.find(b=>id(b)===x.id)?.series!==x.to))return alert('Refresh and inspect your library before undoing.');
    if(!confirm('Restore the previous series assignments?'))return;
    const prior=books,original=new Map(undo.map(x=>[x.id,x.from]));
    books=books.map(b=>original.has(id(b))?{...b,series:original.get(id(b))}:b);
    if(await commit({refreshView:false})){undo=null;target.textContent='Series assignments restored.'}
    else books=prior;
   };
  };
 }


 function openValuationBatch(){
  const owner=typeof cloudUser!=='undefined'?cloudUser?.uid:'';
  if(!owner)return;
  const pending=missingReplacementBooks(own()).filter(b=>!b.demo).slice(0,5);
  const dialog=document.getElementById('modal');if(!dialog)return;
  if(dialog.open)dialog.close();
  dialog.classList.add('v122-modal');
  dialog.innerHTML='<div class="row spread"><h2>Review Replacement Estimates</h2><button type="button" class="secondary" data-close>Close</button></div><p class="muted">Look up up to five missing estimates at a time. Special editions are intentionally excluded. Quotes include known US shipping before tax; nothing is saved automatically.</p><p><button type="button" class="secondary" data-look>Look Up Estimates</button></p><div data-batch-results role="status"></div>';
  dialog.showModal();
  const output=dialog.querySelector('[data-batch-results]'),look=dialog.querySelector('[data-look]'),isCurrent=()=>dialog.open&&output.isConnected&&cloudUser?.uid===owner&&auth?.currentUser?.uid===owner;
  dialog.querySelector('[data-close]').onclick=()=>{dialog.close();dialog.classList.remove('v122-modal')};
  if(!pending.length){look.disabled=true;output.textContent='All physical books have replacement estimates.';return}
  look.onclick=async()=>{
   if(!isCurrent()||!cloudReady||cloudBusy||navigator.onLine===false)return output.textContent='Connect and finish syncing first.';
   if(typeof requestReplacementQuote!=='function'||typeof replacementRequest!=='function'||typeof matchingReplacementQuote!=='function')return output.textContent='Replacement quote service is not available.';
   look.disabled=true;output.textContent='Reviewing up to '+pending.length+' books…';
   const blocks=[];
   for(const book of pending){
    if(!isCurrent())return;
    const request=replacementRequest(book),row=document.createElement('section');
    row.className='v122-group';
    row.innerHTML='<h3>'+safe(book.title||'Untitled')+'</h3><p class="muted" data-quote-status></p>';
    output.append(row);
    const status=row.querySelector('[data-quote-status]');
    if(request.message){status.textContent=request.message;blocks.push(row);continue}
    try{
     const result=await requestReplacementQuote(request);
     if(!isCurrent())return;
     const q=result?.quote;
     if(!matchingReplacementQuote(q,request)){status.textContent='No verified delivered-price match. Enter an estimate manually in the book editor.';continue}
     status.textContent=q.source+' · '+amount(q.totalCents/100)+' including US shipping · '+q.quotedAt.slice(0,10)+'.';
     const link=document.createElement('a');link.href=q.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='View Price Source';row.append(link);
     const apply=document.createElement('button');apply.type='button';apply.textContent='Save This Estimate';apply.setAttribute('data-confirm-action','');row.append(apply);
     apply.onclick=async()=>{
      if(!isCurrent()||!cloudReady||cloudBusy||navigator.onLine===false)return status.textContent='Connect before saving.';
      const original=books.find(b=>id(b)===id(book));
      if(original!==book||numeric(book.replacementValue))return status.textContent='Book details changed. Refresh before applying a quote.';
      if(!matchingReplacementQuote(q,replacementRequest(book)))return status.textContent='This offer no longer matches this edition.';
      if(!confirm('Save the verified delivered replacement estimate of '+amount(q.totalCents/100)+' for '+book.title+'?'))return;
      const previous=books,next={...book,replacementValue:(q.totalCents/100).toFixed(2),valuationSource:q.source+' delivered quote',valuationDate:q.quotedAt.slice(0,10),replacementQuote:q};
      if(typeof recordInsuranceValuation==='function')recordInsuranceValuation(book,next);
      books=books.map(b=>id(b)===id(book)?next:b);apply.disabled=true;
      if(await commit({refreshView:false})){status.textContent='Saved '+amount(q.totalCents/100)+' including US shipping, with source evidence and valuation history.';apply.remove()}
      else{books=previous;apply.disabled=false;status.textContent='Save was not completed.'}
     };
    }catch(e){if(isCurrent())status.textContent=e?.message||'Price service unavailable. No changes were made.'}
   }
   if(isCurrent()){look.disabled=false;look.textContent='Repeat Lookup';}
  };
 }


 const draftFields=['title','author','publisher','published','genre','language','edition'];
 const textField=v=>String(v??'');
 function draftConflicts(base,changes,server){return Object.keys(changes).filter(k=>textField(base[k])!==textField(server[k]))}
 const draftAllowed=()=>typeof cloudUser!=='undefined'&&!!cloudUser?.uid&&typeof offlineRecord==='function';
 const draftCurrent=owner=>cloudUser?.uid===owner&&auth?.currentUser?.uid===owner;
 async function draftState(owner){if(!draftCurrent(owner))throw Error('Account changed.');const r=await offlineRecord(owner);return r?.draftsV122||{}}
 async function writeDraft(owner,bookId,value){
  if(!draftCurrent(owner))throw Error('Account changed.');
  await offlineRecord(owner,r=>{
   const drafts={...(r.draftsV122||{})};
   if(value)drafts[bookId]=value;else delete drafts[bookId];
   return {...r,draftsV122:drafts};
  });
 }
 function openOfflineDrafts(){
  const owner=typeof cloudUser!=='undefined'?cloudUser?.uid:'';
  if(!owner||!draftAllowed())return alert('Offline drafts require a signed-in cached library.');
  const dialog=document.getElementById('modal');if(!dialog)return;
  if(dialog.open)dialog.close();dialog.classList.add('v122-modal');
  dialog.innerHTML='<div class="row spread"><h2>Offline Book Drafts</h2><button type="button" class="secondary" data-close>Close</button></div><p class="muted">Create or revise book metadata drafts without Wi-Fi. Drafts remain on this device and do not change the cloud until you choose Sync. Server conflicts are never silently overwritten.</p><input type="search" data-search placeholder="Search My Books" aria-label="Search Cached Books"><div data-draft-summary role="status"></div><div data-draft-books></div>';
  dialog.showModal();
  dialog.querySelector('[data-close]').onclick=()=>{dialog.close();dialog.classList.remove('v122-modal')};
  const output=dialog.querySelector('[data-draft-books]'),status=dialog.querySelector('[data-draft-summary]'),search=dialog.querySelector('[data-search]');
  const booksOwn=()=>own().filter(b=>!!id(b));
  async function refresh(){
   if(!draftCurrent(owner)||!dialog.open)return;
   let drafts;try{drafts=await draftState(owner)}catch(e){status.textContent=e.message;return}
   status.textContent=Object.keys(drafts).length+' unsynced draft(s) on this device.';
   const q=norm(search.value),items=booksOwn().filter(b=>!q||norm(b.title).includes(q)||norm(b.author).includes(q)).slice(0,80);
   output.innerHTML=items.map(b=>'<div class="v122-cleanup-item"><span>'+safe(b.title||'Untitled')+'</span><button type="button" class="secondary" data-draft-book="'+safe(id(b))+'">'+(drafts[id(b)]?'Review Draft':'Create Draft')+'</button></div>').join('')||'<p>No matching books cached.</p>';
   output.querySelectorAll('[data-draft-book]').forEach(btn=>btn.onclick=()=>edit(btn.dataset.draftBook,drafts[btn.dataset.draftBook]));
  }
  search.oninput=()=>refresh();
  async function edit(bookId,existing){
   const current=booksOwn().find(b=>id(b)===bookId);if(!current)return;
   dialog.innerHTML='<div class="row spread"><h2>Offline Metadata Draft</h2><button type="button" class="secondary" data-close>Close</button></div><p>'+safe(current.title)+'</p><form data-draft-form>'+draftFields.map(k=>'<label>'+safe(k.charAt(0).toUpperCase()+k.slice(1))+'<input name="'+k+'" maxlength="500" value="'+safe(existing?.changes?.[k]??current[k]??'')+'"></label>').join('')+'<p role="status" data-status></p><button type="submit" data-confirm-action>Save Draft On Device</button> <button type="button" class="secondary" data-sync>Sync Draft</button> <button type="button" data-destructive-action data-discard>Discard Draft</button></form>';
   dialog.querySelector('[data-close]').onclick=()=>{dialog.close();dialog.classList.remove('v122-modal')};
   const form=dialog.querySelector('[data-draft-form]'),msg=dialog.querySelector('[data-status]');
   let draft=existing||null;
   form.onsubmit=async e=>{
    e.preventDefault();if(!draftCurrent(owner))return;
    const base=draft?.base||Object.fromEntries(draftFields.map(k=>[k,textField(current[k])]));
    const changes=Object.fromEntries(draftFields.map(k=>[k,textField(form.elements[k].value).trim()]).filter(([k,v])=>v!==textField(base[k])));
    if(!Object.keys(changes).length)return msg.textContent='No unsaved differences. Nothing to queue.';
    if(changes.title==='')return msg.textContent='Title cannot be blank.';
    draft={base,changes,at:Date.now()};
    try{await writeDraft(owner,bookId,draft);msg.textContent='Saved on this device. Sync when connected.'}catch(e){msg.textContent='Could not save offline draft: '+e.message}
   };
   form.querySelector('[data-discard]').onclick=async()=>{
    if(!draft||!confirm('Discard the unsynced local draft for this book?'))return;
    try{await writeDraft(owner,bookId,null);draft=null;msg.textContent='Draft discarded. No cloud record was changed.'}catch(e){msg.textContent=e.message}
   };
   form.querySelector('[data-sync]').onclick=async()=>{
    if(!draft)return msg.textContent='Save a local draft first.';
    if(!draftCurrent(owner)||!cloudReady||cloudBusy||navigator.onLine===false||offlineCached||pendingAdds?.length)return msg.textContent='Sign in, connect and finish pending synchronization before syncing drafts.';
    const ref=sdk.doc(cloudRefs(owner).books,bookId);
    const sync=async entry=>sdk.runTransaction(store,async tx=>{
     const snap=await tx.get(ref);if(!snap.exists())throw Error('This book was deleted in the cloud. No changes were made.');
     const cloud=snap.data(),conflicts=draftConflicts(entry.base,entry.changes,cloud);
     if(conflicts.length){const err=Error('Conflicting fields: '+conflicts.join(', '));err.conflicts=conflicts;throw err}
     tx.update(ref,entry.changes);
    });
    const button=form.querySelector('[data-sync]');button.disabled=true;msg.textContent='Comparing with cloud…';
    try{
     try{await sync(draft)}catch(e){
      if(!e.conflicts)throw e;
      const snap=await sdk.getDocFromServer(ref);
      if(!snap.exists())throw Error('Cloud book no longer exists.');
      const cloud=snap.data(),conflicts=draftConflicts(draft.base,draft.changes,cloud);
      if(!conflicts.length)throw Error('Cloud changed during review. Retry syncing.');
      const details=conflicts.map(k=>k+': cloud "'+textField(cloud[k])+'" vs draft "'+textField(draft.changes[k])+'"').join('\n');
      if(confirm('Conflicting edits detected:\n'+details+'\n\nOK: Use my draft for these fields. Cancel: keep the cloud values.')){
       const revised={...draft,base:{...draft.base,...Object.fromEntries(conflicts.map(k=>[k,textField(cloud[k])]))}};
       await writeDraft(owner,bookId,revised);draft=revised;
      }else{
       const remaining=Object.fromEntries(Object.entries(draft.changes).filter(([k])=>!conflicts.includes(k)));
       draft={...draft,changes:remaining};
       if(!Object.keys(remaining).length){await writeDraft(owner,bookId,null);draft=null;msg.textContent='Cloud values kept. Draft discarded.';return}
       await writeDraft(owner,bookId,draft);
      }
      await sync(draft);
     }
     await writeDraft(owner,bookId,null);draft=null;
     if(draftCurrent(owner)){adopt(await pullCloud());msg.textContent='Draft synchronized. Cloud data updated safely.'}
    }catch(e){msg.textContent='Draft retained: '+(e.message||'Sync failed.')}
    finally{if(form.isConnected)button.disabled=false}
   };
  }
  refresh();
 }

 const sectionChoices=[['audit','Field Review & Book Covers'],['overview','Insights'],['duplicates','Duplicates'],['series','Series'],['shelves','Bookshelves'],['valuation','Valuation'],['catalog','Catalog Health'],['drafts','Offline Drafts']];
 let currentSection='audit',currentOwner='',shelfSort='title',shelfView='covers';
 function panel(){
  const main=document.getElementById('app');if(!main||typeof cloudUser==='undefined'||!cloudUser?.uid)return;
  const host=document.createElement('section');host.className='card v122-page';host.id='collectionIntelligencePage';host.innerHTML='<h3 hidden>Collection Intelligence</h3><div class="v122-content"></div>';main.append(host);
 }
 function open(kind='audit'){
  if(typeof cloudUser==='undefined'||!cloudUser?.uid)return alert('Sign in to review collection intelligence.');
  if(currentOwner!==cloudUser.uid){currentOwner=cloudUser.uid;shelfSort='title';shelfView='covers'}
  currentSection=sectionChoices.some(([key])=>key===kind)?kind:'audit';
  if(typeof go==='function')go('more','health');
 }
 function openNotificationHistory(){
  const owner=cloudUser?.uid;if(!owner||typeof openPhotoDialog!=='function')return;
  const {dialog,finish}=openPhotoDialog('Notification History','<div class="notification-history-scroll"></div>');
  dialog.classList.add('notification-history-dialog');dialog.querySelector('[data-cancel]').textContent='Close';
  const area=dialog.querySelector('.notification-history-scroll');
  function draw(){if(!dialog.open)return;if(cloudUser?.uid!==owner){finish();return}area.innerHTML=renderBody('notifications',own());const read=area.querySelector('[data-v122-read]'),clear=area.querySelector('[data-v122-clear]');read.onclick=()=>{if(cloudUser?.uid!==owner)return finish();writeInbox(readInbox().map(n=>({...n,read:true})));draw()};clear.onclick=()=>{if(cloudUser?.uid!==owner)return finish();if(confirm('Permanently clear notification history on this device?')){writeInbox([]);draw()}};area.querySelectorAll('[data-v122-notification]').forEach(btn=>btn.onclick=()=>{if(cloudUser?.uid!==owner)return finish();const n=readInbox().find(row=>row.id===btn.dataset.v122Notification);if(!n)return;writeInbox(readInbox().map(row=>row.id===n.id?{...row,read:true}:row));if(n.kind==='test'){draw();return}finish();if(typeof openPushDestination==='function')openPushDestination(n.data||n.kind,true)})}
  draw();
 }
 function mount(host,rail){
  if(!rail)return;
  let picker=rail.querySelector('[data-v122-picker]');
  if(!host){picker?.remove();return}
  const account=cloudUser?.uid;if(!account)return;
  if(currentOwner!==account){currentOwner=account;currentSection='audit';shelfSort='title';shelfView='covers'}
  if(!picker){picker=document.createElement('select');picker.dataset.v122Picker='';picker.className='v122-picker';picker.setAttribute('aria-label','Collection Health Section');picker.innerHTML=sectionChoices.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('');rail.append(picker)}
  function select(k){if(typeof cloudUser==='undefined'||cloudUser?.uid!==account||!host.isConnected)return;currentSection=k;picker.value=k;const audit=k==='audit';for(const card of host.parentElement.children){if(card!==host&&card.dataset.moreSection==='health')card.hidden=!audit}host.hidden=audit;if(audit)return;const el=host.querySelector('.v122-content');el.dataset.section=k;el.innerHTML=renderBody(k,own(),{shelfSort,shelfView});const sortShelf=el.querySelector('[data-v122-shelf-sort]');if(sortShelf)sortShelf.onchange=()=>{shelfSort=sortShelf.value;select('shelves')};const viewShelf=el.querySelector('[data-v122-shelf-view]');if(viewShelf)viewShelf.onchange=()=>{shelfView=viewShelf.value;select('shelves')};const batch=el.querySelector('[data-v122-batch]');if(batch)batch.onclick=openValuationBatch;const exportButton=el.querySelector('[data-v122-valuation-export]');if(exportButton)exportButton.onclick=exportMissingReplacement;el.querySelectorAll('[data-v122-edit-series]').forEach(btn=>btn.onclick=()=>{const book=own().find(b=>id(b)===btn.dataset.v122EditSeries);if(!book)return;globalThis.__ttcReturnToIntelligence=()=>{if(host.isConnected)select(k);else open(k)};if(typeof editBook==='function')editBook(book.id,{},true)});el.querySelectorAll('[data-v122-dup]').forEach(btn=>btn.onclick=()=>{const g=dups(own()).find(g=>dupGroupId(g)===btn.dataset.v122Dup);if(!g)return;setDuplicateReviewed(g,!duplicateReviews()[dupGroupId(g)]);select('duplicates')});el.querySelectorAll('[data-v125-discover-series]').forEach(btn=>btn.onclick=async()=>{const g=seriesGroups(own()).find(x=>norm(x.label)===btn.dataset.v125DiscoverSeries),out=btn.parentElement.querySelector('[data-series-results]');if(!g||typeof fetchJSON!=='function')return;btn.disabled=true;out.textContent='Searching Series Metadata…';try{const result=await discoverSeries(g,fetchJSON);if(!out.isConnected||cloudUser?.uid!==account)return;if(result.message){out.textContent=result.message;return}const held=result.rows.filter(x=>x.owned),missing=result.rows.filter(x=>!x.owned);out.innerHTML='<p>'+held.length+' Owned · '+missing.length+' Not In Your Library (Known Catalog Matches)</p><p class="muted">'+(result.limited?'Search Limited. ':'')+'Google Books metadata may be incomplete. These are known matches, not a verified full series checklist.</p>'+(result.rows.length?'<ul>'+result.rows.map(x=>'<li><strong>'+safe(x.title)+'</strong> · '+(x.owned?'Owned':'Not In Your Library')+'</li>').join('')+'</ul>':'<p>No titles with matching series and author metadata were found. This does not establish that your series is complete.</p>')}catch(e){if(out.isConnected&&cloudUser?.uid===account)out.textContent='Series lookup unavailable. Try again later; your library has not been changed.'}finally{if(btn.isConnected)btn.disabled=false}});const cleanup=el.querySelector('[data-v122-cleanup]');if(cleanup)cleanup.onclick=openSeriesCleanup;const seriesManager=el.querySelector('[data-v122-series-manager]');if(seriesManager)seriesManager.onclick=()=>{if(typeof openOrganization==='function')openOrganization('series')};const draftsButton=el.querySelector('[data-v122-open-drafts]');if(draftsButton)draftsButton.onclick=openOfflineDrafts;el.querySelectorAll('[data-v122-book]').forEach(btn=>btn.onclick=()=>{const book=own().find(b=>id(b)===btn.dataset.v122Book);if(!book)return;const returnTab=k;globalThis.__ttcReturnToIntelligence=()=>{currentSection=returnTab;if(host.isConnected)select(returnTab);else open(returnTab)};if(typeof editBook==='function')editBook(book.id)})}

  picker.onchange=()=>{if(picker.value!==currentSection&&typeof ttcRememberNavigation==='function')ttcRememberNavigation();select(picker.value)};
  select(currentSection);
 }
 window.TTCCollectionIntelligence=Object.freeze({open,panel,mount,section:()=>currentSection,setSection:k=>{currentSection=sectionChoices.some(([id])=>id===k)?k:'audit'},resetSection:()=>{currentSection='audit'},openNotificationHistory,openSeriesCleanup,openValuationBatch,openOfflineDrafts,draftConflicts,duplicates:dups,series:seriesGroups,seriesCandidates,recordNotification,canonicalISBN,missingReplacementBooks,exportMissingReplacement});
})();
