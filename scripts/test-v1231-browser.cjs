const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
 const page=await browser.newPage({viewport:{width:360,height:800}});
 page.setDefaultTimeout(4000);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('https://test.invalid/',r=>r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}));
 await page.goto('https://test.invalid/');await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(()=>{
  document.getElementById('testingNotice').remove();
  cloudUser={uid:'test'};auth={currentUser:cloudUser};cloudReady=true;webSubscriptionAccess={owner:'test',plan:'annual',paidThroughMs:null};
  settings=defaults();settings.goals={[yearNow]:20};
  books=[{id:'a',title:'Sample',author:'Test',format:'Audiobook',status:'Reading',readings:[],owned:true},{id:'b',title:'Other',author:'Test',format:'Paperback',status:'Finished',wishlist:true,readings:[{started:today(),finished:today()}]}];
  commit=async()=>true;render=()=>goals();goals();
 });
 await page.evaluate(()=>{
  window.originalLookup=ttcCatalogLookup;window.originalCache=startConnectedCache;
  startConnectedCache=()=>null;
  const isbn='9781982146702';
  books.push({id:'match',title:'Different Title',author:'Example',isbn,owned:true});
  books[0].isbn=isbn;books[0].matchingLinks=[{source:'catalog',id:isbn}];
  ttcCatalogLookup=async()=>[{book:{isbn,title:'The Great Gatsby',author:'F. Scott Fitzgerald'}}];
  viewBook('a');
 });
 await page.locator('.manual-match-card button').click();
 await page.getByText(/Different Title · Example/).waitFor();
 await page.locator('[data-manual-links]').getByText(/The Great Gatsby/).waitFor();
 await page.evaluate(()=>{ttcCatalogLookup=async()=>{throw Error('offline')}});
 await page.locator('#manualMatchSearch').fill('9781982146702');await page.locator('#manualMatchSearch').press('Enter');
 await page.locator('[data-match-status]').filter({hasText:/unavailable/}).waitFor();
 await page.locator('.book-photo-dialog [data-cancel]').click();
 await page.evaluate(()=>new Promise(resolve=>{
  ttcCatalogLookup=window.originalLookup;startConnectedCache=window.originalCache;books.pop();delete books[0].isbn;delete books[0].matchingLinks;
  modal.addEventListener('close',()=>resolve(),{once:true});modal.close();
 }));
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:780});
  const aligned=await page.evaluate(()=>{
   const card=document.createElement('section');card.className='card';
   card.innerHTML='<h3>Cloud Account</h3><div class="account-status-row"><span id="cloudStatus" class="connection-status"></span><button id="cloudLogout" class="secondary">Sign Out</button></div>';
   document.querySelector('#app').append(card);addBillingButton(card);
   const h=card.querySelector('h3'),badge=h.querySelector('#testerPlan'),label=h.firstElementChild;
   badge.hidden=false;
   const ok=['Free',...Object.values(billingNames)].every(text=>{
    badge.textContent=text;
    const l=label.getBoundingClientRect(),r=badge.getBoundingClientRect(),box=h.getBoundingClientRect();
    return getComputedStyle(h).textAlign==='left'&&Math.abs(l.left-box.left-6)<1&&l.right<=r.left&&Math.abs(box.right-r.right-6)<1&&r.right<=innerWidth&&r.height<=26;
   });
   const status=card.querySelector('#cloudStatus'),logout=card.querySelector('#cloudLogout');
   const heights=['Synced','Disconnected'].every(text=>{
    status.textContent=text;
    return status.offsetHeight===26&&status.offsetHeight===logout.offsetHeight&&status.scrollWidth<=status.clientWidth;
   });
   badge.hidden=true;const centered=getComputedStyle(h).textAlign==='center';h.innerHTML='<span>Left</span><span>Middle</span><span>Right side</span>';
   const [a,b,c]=Array.from(h.children,x=>x.getBoundingClientRect()),rect=h.getBoundingClientRect();
   const triple=Math.abs(b.left+b.right-rect.left-rect.right)<2&&a.right<=b.left&&c.left>=b.right;
   card.remove();
   return ok&&centered&&heights&&triple;
  });
  assert.ok(aligned,'Account header and status sizes at '+width);
 }
 await page.setViewportSize({width:360,height:800});
 const sample=await page.evaluate(()=>{
  const prior=settings.homeTiles;settings.homeTiles=['streak'];
  const tile=homeReadingStreak();settings.homeTiles=prior;
  return {tile,icons:[0,1,2,4,7,14,29,30,365].map(streakIcon),paper:homeBookProgress({format:'Paperback',pages:200,currentPage:50}),audio:homeBookProgress({format:'Audiobook',listeningPercent:62}),unknown:homeBookProgress({currentPage:10})};
 });
 assert.match(sample.tile,/Reading Streak/);
 assert.deepEqual(sample.icons,['☹️','🌱','📖','⭐','🔥','🔥🔥','🔥🔥','🔥🔥🔥','🔥🔥🔥']);
 assert.match(sample.paper,/width:25%/);assert.match(sample.audio,/width:62%/);assert.equal(sample.unknown,'');
 const badges=await page.evaluate(()=>{
  const node=document.createElement('div');document.body.append(node);
  const labels=['Owned','Physical','Hardcover','Paperback','Mass market paperback','Audiobook','eBook','Kindle eBook','Other','Read','Currently Reading','Borrowed','Book Club','TBR','Wishlist','Lendable','Inventory','Recently Added','Recently Read'];
  node.innerHTML=collectionPillRows([...labels.map(l=>[l,true]),['Signed Copy',true,'signed'],['First Edition',true,'first'],['ARC',true,'arc']]);
  const colors=[...node.querySelectorAll('.pill')].map(p=>getComputedStyle(p).backgroundColor);node.remove();return colors;
 });
 assert.equal(new Set(badges.slice(0,-3)).size,badges.length-3);
 assert.ok(badges.slice(-3).every(c=>c==='rgb(255, 228, 164)'));
 for(const filled of [false,true]){
  await page.evaluate(filled=>{
   if(filled)books[1].insuranceDocuments=[{id:'r1',title:'Test receipt',kind:Object.keys(insuranceDocumentKinds)[0]}];
   viewBook(filled?'b':'a');
  },filled);
  const headers=await page.locator('#modal :is(.insurance-evidence,.reading-history-card,.manual-match-card)>h3').evaluateAll(nodes=>nodes.map(n=>[n.textContent,getComputedStyle(n).borderRadius,getComputedStyle(n).textAlign,getComputedStyle(n).backgroundColor]));
  assert.deepEqual(headers.map(h=>h[0]),['Reading History','Book Matching']);
  assert.ok(headers.every(h=>h[1]==='6px'&&h[2]==='center'&&h[3]===headers[0][3]));
  assert.equal(await page.locator('.insurance-evidence').count(),0,'Neither an owned audiobook nor a wishlist book shows insurance records');
  assert.equal((await page.locator('.reading-history-card').innerText()).includes('No reading dates recorded.'),!filled);
  await page.evaluate(()=>new Promise(resolve=>{modal.addEventListener('close',()=>resolve(),{once:true});modal.close()}));
 }
 for(const framed of [false,true]){
  await page.evaluate(framed=>{
   const c=document.createElement('canvas');c.width=300;c.height=600;
   openBookCoverPreview({title:'Sample',cover:c.toDataURL(),catalogCoverFrame:framed?{x:0,y:0,w:300,h:450,width:300,height:600}:null});
  },framed);
  await page.waitForSelector('.book-cover-viewer .cover-wrap[style*="preview-ratio"]');
  const rect=await page.locator('.book-cover-viewer .cover-wrap').evaluate(el=>[el.offsetWidth,el.offsetHeight,getComputedStyle(el).borderRadius,getComputedStyle(el).overflow]);
  assert.ok(rect[0]>100&&Math.abs(rect[0]/rect[1]-(framed?2/3:0.5))<0.01&&rect[2]==='6px'&&rect[3]==='hidden',JSON.stringify(rect));
  await page.locator('.book-photo-dialog [data-cancel]').click();
 }
 assert.equal(await page.locator('#goalReports>.card>h3').count(),4);
 assert.equal(await page.locator('#app .goal-card .card').count(),0);
 assert.equal(await page.locator('.month-bars i').count(),12);
 assert.ok(await page.locator(".month-bars i").evaluateAll(bars=>bars.every(bar=>bar.offsetHeight===(bar.previousElementSibling.textContent==="0"?2:54))));
 assert.equal(await page.locator('.completed-date').count(),1);
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:750});
  assert.equal(await page.locator('.year-books hr').count(),0);
  for(const selector of ['#ownershipForm','#annualForm']){
   assert.ok(await page.locator(selector+' button').evaluate(button=>button.getBoundingClientRect().bottom<=button.closest('.goal-card').querySelector('.stat').getBoundingClientRect().top));
  }
  assert.ok(await page.locator('.goal-card>h3,.year-books>h3').evaluateAll(headers=>headers.length>=3&&headers.every(h=>getComputedStyle(h).borderRadius==='6px')));
  const layout=await page.evaluate(()=>['#year','#bookGoal','#annualForm button'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.y+b.height/2,b.right]}));
  assert.ok(layout.every(([y,r])=>Math.abs(y-layout[0][0])<3&&r<=width),JSON.stringify(layout))
 }
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 await click('Log Reading');
 assert.equal(await page.locator('.daily-current strong').textContent(),'Sample');
 await click('No');
 const search=page.locator('.daily-body input[type=search]'),result=page.locator('.daily-results button');
 assert.equal(await result.count(),0);
 for(const q of ['sample','   ','Test','']){await search.fill(q);assert.equal(await result.count(),!q.trim()?0:q==='Test'?2:1)}
 await search.fill('Sample');await result.click();
 await page.locator('.daily-body [name=listeningPercent]').fill('42');await click('Still Reading');
 assert.equal(await page.evaluate(()=>books[0].listeningPercent),42);
 assert.equal(await page.evaluate(()=>readingCalendar(books).size),1);
 const log=page.locator('.daily-body');
 const finishBook=async()=>{
  const reading=await page.evaluate(()=>books[0].status==='Reading');
  await click('Log Reading');
  if(reading){
   assert.equal(await page.locator('.daily-current strong').textContent(),'Sample');
   await click('Yes');
  }else{
   assert.equal(await search.inputValue(),'');
   await search.fill('Sample');await result.click();
  }
  await click('Finished');
  assert.equal(await log.locator('[data-rating-star]').count(),4);
 };
 const long='A long review. '.repeat(200);
 await finishBook();await log.locator('textarea').fill(long);
 await log.locator('[data-rating-star="3"]').click();await page.locator('dialog[open]').getByRole('button',{name:'Save',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>[books[0].notes,books[0].rating,books[0].readings.at(-1).note]),[long,3,'']);
 await page.locator('[data-book="a"] .thought-bubble').click();
 const popup=page.getByRole('dialog',{name:'Thoughts And Feelings'});
 assert.equal(await popup.locator('[data-book-thoughts]').textContent(),long);
 assert.equal(await popup.locator('input,textarea,.reading-history-card,.book-actions').count(),0);
 assert.equal(await page.locator('dialog[open]').count(),1);
 assert.equal(await page.evaluate(()=>modal.open),false);
 await popup.getByRole('button',{name:'Close Thoughts And Feelings'}).click();
 await popup.waitFor({state:'detached'});
 assert.equal(await page.locator('[data-book="a"] .thought-bubble:focus').count(),1);
 await finishBook();assert.equal(await log.locator('textarea').inputValue(),long);
 assert.equal(await log.locator('[aria-pressed=true]').getAttribute('data-rating-star'),'3');
 await log.locator('textarea').fill('discard');await log.locator('[data-rating-star="2"]').click();await click('Skip & Save');
 assert.deepEqual(await page.evaluate(()=>[books[0].notes,books[0].rating]),[long,3]);
 await page.evaluate(()=>{books[0].title='Long title '.repeat(12);goals()});
 for(const width of [320,375,768]){
  await page.setViewportSize({width,height:760});
  const check=await page.locator('#goalReports .book[data-book]').evaluateAll(rows=>rows.map((e,i)=>{
   const time=e.querySelector('time');time.textContent=i?'Dec 6, 2026':'Dec 16, 2026';
   const style=getComputedStyle(e);
   return [style.borderTopWidth,style.borderBottomWidth,getComputedStyle(time).whiteSpace,e.scrollWidth<=e.clientWidth+1,time.getBoundingClientRect().right<=e.querySelector('.book-chevron').getBoundingClientRect().left+1];
  }));
  assert.deepEqual(check,[['0px','0px','nowrap',true,true],['1px','0px','nowrap',true,true]]);
 }
 await page.evaluate(()=>{document.querySelector('#app').replaceChildren();healthPanel()});
 assert.match(await page.locator('#healthTotals').innerText(),/2 books reviewed/);
 assert.equal(await page.locator('#healthScope,#healthCategory').count(),0);
 await page.check('#healthOnlyMissing');
 assert.ok(await page.isChecked('#healthOnlyMissing'));
 // Older library records should benefit without being edited or re-saved.
 await page.addScriptTag({path:'v122-intelligence.js'});
 const review=async(rows,free=false)=>page.evaluate(({rows,free})=>{
  const app=document.getElementById('app');app.replaceChildren();
  mobileAccess=free?{mode:'free',owner:cloudUser.uid}:null;
  healthField='';healthOnlyMissing=false;
  books=rows.map(b=>({id:b.title,author:'Reader',published:'2024',cover:'cover.jpg',owned:true,genre:'History',readings:[],...b}));
  const before=JSON.stringify(books);
  healthPanel();
  if(!free){
   TTCCollectionIntelligence.panel();
   const rail=document.createElement('div');app.append(rail);
   TTCCollectionIntelligence.mount(document.getElementById('collectionIntelligencePage'),rail);
   const picker=rail.querySelector('select');picker.value='catalog';picker.dispatchEvent(new Event('change'));
  }
  if(JSON.stringify(books)!==before)throw Error('Review changed a stored book');
 },{rows,free});
 const audio={title:'Audio',format:'Audiobook'},print={title:'Print',format:'Paperback'};
 const auditRow=label=>page.locator('#healthGroups .audit-row').filter({has:page.getByText(label,{exact:true})});
 const catalogISBN=()=>page.locator('.v122-stat').filter({hasText:'Missing ISBN'}).locator('strong').textContent();
 const scoreCounts=()=>page.locator('#healthTotals .health-score .stat-lines>div').evaluateAll(rows=>
  Object.fromEntries(rows.map(row=>[row.querySelector('span').textContent,row.querySelector('strong').textContent])));
 const digital=[audio,{title:'Kindle',format:'Kindle eBook',edition:'Revised'},
  {title:'Amazon',format:'eBook',digitalPlatform:'Kindle Unlimited',edition:'Revised'},
  {title:'ASIN',format:'eBook',asin:'B012345678',edition:'Revised'}];
 await review(digital);
 assert.match(await page.locator('#healthTotals').innerText(),/100% core details complete/);
 assert.equal(await auditRow('Valid ISBN or ASIN').count(),0);
 assert.equal((await scoreCounts())['Valid ISBN or ASIN'],'Not applicable');
 assert.equal((await scoreCounts()).Format,'4 of 4');
 assert.equal(await auditRow('Edition').locator('.audit-count').textContent(),'0 missing ›');
 assert.equal(await catalogISBN(),'0');
 assert.equal(await page.locator('.v122-content [data-v122-book]').count(),0);
 await review([...digital,print,{title:'Invalid',format:'Audiobook',isbn:'9780306406158'},
  {title:'Valid',format:'Audiobook',isbn:'9780306406157'},
  {title:'Exempt',format:'Hardcover',noISBN:true,edition:'First'}]);
 // Five details for each of five exempt copies, six for each other copy. Two ISBNs need attention.
 assert.match(await page.locator('#healthTotals').innerText(),/95% core details complete/);
 assert.equal(await catalogISBN(),'1');
 await page.locator('[data-v122-picker]').selectOption('audit');
 assert.equal(await auditRow('Valid ISBN or ASIN').locator('.audit-count').textContent(),'2 to review ›');
 await auditRow('Valid ISBN or ASIN').click();
 const resultIDs=()=>page.locator('#healthResults [data-book]').evaluateAll(els=>els.map(el=>el.dataset.book));
 assert.deepEqual(await resultIDs(),['Print','Invalid']);
 assert.equal(await auditRow('Edition').locator('.audit-count').textContent(),'0 missing ›');
 await auditRow('Edition').click();
 assert.deepEqual(await resultIDs(),[]);
 await review([print,{...print,title:'Special',firstEdition:true},{title:'eBook',format:'eBook'},audio]);
 await page.locator('[data-v122-picker]').selectOption('audit');
 assert.equal(await auditRow('Edition').locator('.audit-count').textContent(),'1 missing ›');
 await auditRow('Edition').click();
 assert.deepEqual(await resultIDs(),['Special']);
 await review([audio,{title:'Invalid',format:'Audiobook',isbn:'9780306406158'}]);
 assert.equal(await auditRow('Valid ISBN or ASIN').locator('.audit-count').textContent(),'1 invalid ›');
 assert.equal(await auditRow('Edition').count(),0);
 assert.equal(await catalogISBN(),'0');
 const ids=[
  {...audio,asin:'B012345678',noISBN:true},
  {title:'Kindle',format:'Kindle eBook',asin:' b012345678 ',isbn:'bad'},
  {...print,isbn:'9780306406157',asin:'bad'},
  {title:'Both',format:'Audiobook',isbn:'9780306406157',asin:'B012345678'},
  {title:'Short',format:'Kindle eBook',asin:'B01'},
  {title:'Print ASIN',format:'Paperback',asin:'B012345678'}];
 await review(ids);
 assert.match(await page.locator('#healthTotals').innerText(),/94% core details complete/);
 assert.equal((await scoreCounts()).Format,'6 of 6');
 assert.equal((await scoreCounts())['Valid ISBN or ASIN'],'4 of 6');
 assert.equal(await auditRow('Amazon ASIN').count(),0);
 assert.equal(await catalogISBN(),'1');
 await page.locator('[data-v122-picker]').selectOption('audit');
 await auditRow('Valid ISBN or ASIN').click();
 assert.deepEqual(await resultIDs(),['Short','Print ASIN']);
 await review([ids[4]]);
 assert.equal(await auditRow('Valid ISBN or ASIN').locator('.audit-count').textContent(),'1 invalid ›');
 await review(ids,true);
 assert.match(await page.locator('#app').innerText(),/94% core details complete/);
 assert.match(await page.locator('[data-free-fix]').innerText(),/Short · Valid ISBN or ASIN/);
 // A saved book can lack a format even if all of its other core details are present.
 const unknown={title:'Unknown',isbn:'9780306406157'};
 await review([unknown]);
 assert.match(await page.locator('#healthTotals').innerText(),/83% core details complete/);
 assert.equal((await scoreCounts()).Format,'0 of 1');
 assert.match(await page.locator('#healthTotals').innerText(),/1 book reviewed/);
 assert.equal(await page.locator('.v122-stat').filter({hasText:'Missing Format'}).locator('strong').innerText(),'1');
 assert.equal(await page.locator('.v122-content [data-v122-book="Unknown"]').count(),1);
 await page.locator('[data-v122-picker]').selectOption('audit');
 await page.check('#healthOnlyMissing');
 assert.equal(await auditRow('Format').count(),1);
 assert.match(await auditRow('Format').innerText(),/Core detail.*1 applicable/);
 await auditRow('Format').click();
 assert.deepEqual(await resultIDs(),['Unknown']);
 assert.doesNotMatch(await page.locator('#healthResults').innerText(),/Physical/);
 await review([{title:'Unknown',format:'  ',status:'Reading'}]);
 assert.equal(await catalogISBN(),'0');
 for(const field of ['Page count','Current page','Edition','Valid ISBN or ASIN','Narrator'])assert.equal(await auditRow(field).count(),0,field);
 await review([{...unknown,format:'Audiobook'}]);
 assert.match(await page.locator('#healthTotals').innerText(),/100% core details complete/);
 assert.equal(await auditRow('Narrator').count(),1);
 assert.equal(await auditRow('Page count').count(),0);
 await review([{title:'Unknown',format:'Paperback'}]);
 assert.equal(await auditRow('Page count').count(),1);
 assert.equal(await auditRow('Narrator').count(),0);
 assert.equal(await catalogISBN(),'1');
 await review([{title:'Blank',format:''}],true);
 assert.match(await page.locator('[data-free-fix]').innerText(),/Blank · Format/);
 assert.match(await page.locator('#app').innerText(),/80% core details complete/);
 await review(digital,true);
 assert.match(await page.locator('#app').innerText(),/100% core details complete/);
 assert.equal(await page.locator('[data-free-fix]').count(),0);
 await review([audio,print],true);
 assert.match(await page.locator('[data-free-fix]').innerText(),/Print · Valid ISBN/);
 assert.deepEqual(errors,[]);
 console.log('PASS',engine.name(),'goals, audiobook log, all-record health, compact layout');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
