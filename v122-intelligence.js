/* v1.22.0 Collection Intelligence — candidate; no remote mutations. */
'use strict';
(function(){
 const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const amount=n=>Number(n||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
 const inboxKey=()=>{const uid=typeof cloudUser!=='undefined'?cloudUser?.uid:'';return uid?'ttc-inbox-v122-'+uid:''};
 const readInbox=()=>{try{const k=inboxKey();if(!k)return [];const v=JSON.parse(localStorage.getItem(k)||'[]');return Array.isArray(v)?v.filter(x=>x&&typeof x.kind==='string'&&typeof x.at==='number'&&Date.now()-x.at<90*86400000).slice(0,100):[]}catch{return []}};
 const writeInbox=rows=>{try{const k=inboxKey();if(k)localStorage.setItem(k,JSON.stringify(rows.slice(0,100)))}catch{}};
 const recordNotification=kind=>{if(!inboxKey())return;const allowed=['requiredUpdate','newTester','borrowedReminder','goalReminder','libraryAccess','wishlistMatch','loanRequest','approval','update'];const k=allowed.includes(String(kind))?String(kind):'general';writeInbox([{id:String(Date.now())+'-'+Math.random().toString(36).slice(2),kind:k,at:Date.now(),read:false},...readInbox()])};
 const inboxLabel=kind=>({'requiredUpdate':'Required App Update','newTester':'New Tester Alert','borrowedReminder':'Borrowing Reminder','goalReminder':'Reading Goal Reminder','libraryAccess':'Library Access Update','wishlistMatch':'Wishlist Match','loanRequest':'Borrowing Request','approval':'Account Approval','update':'App Update'})[kind]||'App Notification';

 const own=()=>typeof books!=='undefined'?books.filter(b=>!b.sourceId):[];
 const numeric=v=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=0;
 const name=b=>String(b.title||'Untitled')+(b.author?' — '+b.author:'');
 const id=b=>String(b.id||'');
 const isOwned=b=>b.owned===true&&!b.borrowed;
 const titles=a=>a.map(b=>safe(name(b))).join('; ');
 function dups(a){
  const groups=[],parent=new Map(a.map(b=>[id(b),id(b)]));
  const root=k=>{while(parent.get(k)!==k)k=parent.get(k);return k};
  const unite=(x,y)=>{x=root(x);y=root(y);if(x!==y)parent.set(y,x)};
  const byIdentifier=new Map(),byWork=new Map();
  for(const b of a){
   const isbn=String(b.isbn||'').replace(/[^0-9X]/gi,'').toUpperCase();
   const isbn13=isbn.length===10&&typeof normISBN==='function'?normISBN(isbn):isbn;
   const key=isbn13.length>=10?'isbn:'+isbn13:'';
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
 function card(b){return '<button type="button" class="v122-book" data-v122-book="'+safe(id(b))+'">'+(b.cover&&/^https:\/\//i.test(b.cover)?'<img src="'+safe(b.cover)+'" loading="lazy" alt="">':'<span aria-hidden="true">▤</span>')+'<span><strong>'+safe(b.title||'Untitled')+'</strong><small>'+safe(b.author||'')+'</small></span></button>'}
 function tabs(){return '<div class="v122-tabs" role="tablist">'+[['overview','Insights'],['duplicates','Duplicates'],['series','Series'],['shelves','Bookshelves'],['valuation','Valuation'],['catalog','Catalog Health'],['notifications','Notifications']].map(([k,v])=>'<button type="button" data-v122-tab="'+k+'">'+v+'</button>').join('')+'</div>'}
 function stat(label,value){return '<div class="v122-stat"><strong>'+safe(value)+'</strong><small>'+safe(label)+'</small></div>'}
 function frequency(items){const m=new Map();for(const s of items.filter(Boolean)){const key=String(s);m.set(key,(m.get(key)||0)+1)}return [...m].sort((a,b)=>b[1]-a[1])}
 function renderBody(kind,a){
  const owned=a.filter(isOwned),p=owned.filter(b=>typeof media==='function'?media(b)==='physical':!/audio|ebook/i.test(b.format||''));
  if(kind==='overview'){
   const done=a.filter(b=>b.status==='Finished'),ratings=done.filter(b=>Number(b.rating)>0),genres=frequency(owned.map(b=>b.genre||'Uncategorized'));
   const byYear=frequency(done.flatMap(b=>(b.readings||[]).map(r=>String(r.finished||'').slice(0,4)).filter(x=>/^\d{4}$/.test(x))));
   return '<div class="v122-stats">'+stat('Owned Books',owned.length)+stat('Physical Books',p.length)+stat('Authors',new Set(owned.map(b=>norm(b.author)).filter(Boolean)).size)+stat('Finished Books',done.length)+stat('Average Rating',ratings.length?(ratings.reduce((t,b)=>t+Number(b.rating),0)/ratings.length).toFixed(2):'—')+stat('Tracked Series',seriesGroups(owned).length)+'</div><h3>Top Genres</h3>'+bars(genres.slice(0,12))+'<h3>Reading By Year</h3>'+bars(byYear.slice(0,12));
  }
  if(kind==='duplicates'){
   const groups=dups(a);return '<p class="muted">Potential duplicates are suggestions only. Different copies and editions may be intentional. No books are merged or removed automatically.</p>'+ (groups.length?groups.map((g,i)=>'<section class="v122-group"><h3>Possible Match '+(i+1)+' · '+g.length+' Records</h3>'+g.map(card).join('')+'</section>').join(''):'<p>No likely duplicates found.</p>');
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
    return '<section class="v122-group"><h3>'+safe(g.label)+'</h3><p>'+g.books.filter(isOwned).length+' Owned · '+g.books.length+' Catalog Entries'+(holes.length?' · Unrecorded Positions Between Known Volumes: '+holes.join(', '):'')+'</p>'+(cluster?'<p class="muted">Several books were cataloged with this same series name within one day. Check these assignments if you experienced a series-name carryover.</p>':'')+g.books.map(card).join('')+'</section>';
   }).join('');
   return '<p class="muted">Series and box-set containers are organizational records only. Completeness can be confirmed only against an explicitly verified member checklist. A gap between known volume numbers does not prove a missing book.</p><p><button type="button" class="secondary" data-v122-series-manager>Open Series &amp; Boxed Sets Manager</button></p><h3>Managed Sets</h3>'+(sets||'<p>No managed sets yet.</p>')+'<h3>Series Metadata Review</h3>'+(groups||'<p>No series metadata on cataloged books.</p>');
  }
  if(kind==='shelves'){
   const grouped=frequency(p.map(b=>b.shelf||'Unassigned'));return '<p class="muted">A visual browsing view of physical books by their assigned shelf. Manage shelf names and assignments in Bookshelf & Collections.</p>'+grouped.map(([label,n])=>'<section class="v122-group"><h3>'+safe(label)+' · '+n+'</h3><div class="v122-shelf">'+p.filter(b=>(b.shelf||'Unassigned')===label).map(card).join('')+'</div></section>').join('');
  }
  if(kind==='valuation'){
   const valued=p.filter(b=>numeric(b.replacementValue)),missing=p.filter(b=>!numeric(b.replacementValue)),price=p.filter(b=>numeric(b.price)),market=p.filter(b=>numeric(b.marketValue));
   return '<div class="v122-stats">'+stat('Replacement Total',amount(valued.reduce((t,b)=>t+Number(b.replacementValue),0)))+stat('Purchase Total',amount(price.reduce((t,b)=>t+Number(b.price),0)))+stat('Market Estimates',amount(market.reduce((t,b)=>t+Number(b.marketValue),0)))+stat('Needs Estimate',missing.length)+'</div><p class="muted">Missing values are excluded. Replacement, purchase and market values are distinct estimates, not guaranteed sale prices.</p><h3>Books Without Replacement Estimates</h3>'+(missing.length?missing.slice(0,150).map(card).join(''):'<p>All owned physical books have an estimate.</p>')+(missing.length>150?'<p>Showing first 150 of '+missing.length+'.</p>':'');
  }
  if(kind==='notifications'){const messages=readInbox();return '<p class="muted">Notifications received on this device for the signed-in account. Message contents are not stored here, and this history does not yet synchronize across devices.</p><p><button type="button" data-v122-read data-confirm-action>Mark All As Read</button> <button type="button" data-v122-clear data-destructive-action>Clear History</button></p>'+(messages.length?messages.map(n=>'<div class="v122-group"><strong>'+safe(inboxLabel(n.kind))+'</strong> · '+new Date(n.at).toLocaleString()+(n.read?'':' <strong>Unread</strong>')+'</div>').join(''):'<p>No notifications recorded on this device.</p>')}
  const missingCover=a.filter(b=>!b.cover),missingISBN=a.filter(b=>!b.isbn),missingAuthor=a.filter(b=>!b.author),unassigned=a.filter(b=>!b.genre);
  return '<div class="v122-stats">'+stat('Missing Covers',missingCover.length)+stat('Missing ISBN',missingISBN.length)+stat('Missing Authors',missingAuthor.length)+stat('Missing Genres',unassigned.length)+'</div><p class="muted">Missing values may be appropriate for some editions. This view never edits existing records automatically.</p><h3>Books Needing Review</h3>'+[...new Set([...missingCover,...missingISBN,...missingAuthor,...unassigned])].slice(0,100).map(card).join('');
 }
 function bars(items){if(!items.length)return '<p>No recorded information yet.</p>';const peak=items[0][1]||1;return '<div class="v122-bars">'+items.map(([k,n])=>'<div class="v122-bar"><span>'+safe(k)+'</span><div><i style="width:'+Math.round(n/peak*100)+'%"></i></div><b>'+n+'</b></div>').join('')+'</div>'}
 function open(kind='overview'){
  const account=typeof cloudUser!=='undefined'?cloudUser?.uid:null;if(!account)return alert('Sign in to review collection intelligence.');
  const a=own();const dlg=document.getElementById('modal');if(!dlg)return;
  if(dlg.open&&typeof closeModal==='function')closeModal();
  dlg.classList.add('v122-modal');
  dlg.innerHTML='<div class="row spread"><h2>Collection Intelligence</h2><button type="button" class="secondary" data-v122-close>Close</button></div>'+tabs()+'<div class="v122-content"></div>';
  dlg.showModal();dlg.querySelector('[data-v122-close]').onclick=()=>{dlg.close();dlg.classList.remove('v122-modal')};
  function select(k){if(typeof cloudUser==='undefined'||cloudUser?.uid!==account){dlg.close();return}dlg.querySelectorAll('[data-v122-tab]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.v122Tab===k));b.classList.toggle('active',b.dataset.v122Tab===k)});const el=dlg.querySelector('.v122-content');el.innerHTML=renderBody(k,own());const seriesManager=el.querySelector('[data-v122-series-manager]');if(seriesManager)seriesManager.onclick=()=>{dlg.close();dlg.classList.remove('v122-modal');if(typeof openOrganization==='function')openOrganization('series')};const allRead=el.querySelector('[data-v122-read]');if(allRead)allRead.onclick=()=>{writeInbox(readInbox().map(m=>({...m,read:true})));select('notifications')};const clear=el.querySelector('[data-v122-clear]');if(clear)clear.onclick=()=>{if(!confirm('Permanently clear notification history on this device?'))return;writeInbox([]);select('notifications')};el.querySelectorAll('[data-v122-book]').forEach(btn=>btn.onclick=()=>{const book=own().find(b=>id(b)===btn.dataset.v122Book);if(!book)return;dlg.close();dlg.classList.remove('v122-modal');if(typeof editBook==='function')editBook(book.id)})}
  dlg.querySelectorAll('[data-v122-tab]').forEach(b=>b.onclick=()=>select(b.dataset.v122Tab));select(kind);
 }
 function attach(){
  const main=document.getElementById('app');if(!main||typeof cloudUser==='undefined'||!cloudUser?.uid)return;
  const toolRow=main.querySelector('.library-tool-row');if(toolRow&&!toolRow.querySelector('[data-v122-open]')){
   const b=document.createElement('button');b.type='button';b.className='secondary library-tool-tile';b.dataset.v122Open='';b.textContent='Collection Intelligence';b.onclick=()=>open();toolRow.append(b);
  }
  const moreMenu=document.getElementById('moreTabList');if(moreMenu&&!moreMenu.querySelector('[data-v122-open]')){const b=document.createElement('button');b.type='button';b.dataset.v122Open='';b.textContent='Collection Intelligence';b.onclick=()=>open();moreMenu.append(b)}
 }
 const observer=new MutationObserver(()=>{if(!document.body)return;attach()});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{observer.observe(document.getElementById('app'),{childList:true,subtree:false});attach()});else{observer.observe(document.getElementById('app'),{childList:true,subtree:false});attach()}
 window.TTCCollectionIntelligence=Object.freeze({open,duplicates:dups,series:seriesGroups,recordNotification});
})();
