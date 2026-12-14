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
 page.on('dialog',async d=>{console.log('dialog',d.message());await d.accept()});
 page.on('pageerror',e=>console.error(e.stack));
 const log=page.locator('dialog[open] .daily-body'),form=page.locator('#bookform');
 const answer=name=>log.getByRole('button',{name,exact:true}).click();
 const open=async()=>{await page.evaluate(()=>{openReading(today(),true)});await answer('Yes')};
 const field=name=>page.locator('[name="'+name+'"]');
 const values=async(...names)=>Promise.all(names.map(n=>field(n).inputValue()));
 const position=()=>values('listeningHours','listeningMins','listeningPercent');
 // Assert both conversions during input, before blur, normalization or saving.
 const verifyLiveProgress=async root=>{
  assert.equal(await root.locator('.listening-controls strong').innerText(),'Reading Progress');
  const percent=field('listeningPercent'),minutes=field('listeningMins'),hours=field('listeningHours');
  await percent.fill('25');
  assert.deepEqual(await position(),['1','1','25']);
  assert.ok(await percent.evaluate(el=>el===document.activeElement));
  await hours.fill('2');
  assert.equal(await percent.inputValue(),'49');
  await minutes.fill('2');
  assert.deepEqual(await position(),['2','2','50']);
  await minutes.fill('122');
  assert.deepEqual(await position(),['','122','50']);
  assert.ok(await minutes.evaluate(el=>el===document.activeElement));
  await minutes.blur();
  assert.deepEqual(await position(),['2','2','50']);
  await percent.fill('50');
 };
 const edit=async()=>{await page.evaluate(()=>{if(modal.open)closeModal();editBook('a',{},true)});await form.waitFor()};
 const save=async()=>{await form.evaluate(el=>el.requestSubmit());await page.locator('.book-detail-list').waitFor()};
 const prices=async(price,valuation)=>{
  assert.equal(await field('price').isVisible(),price);
  assert.equal(await field('price').isDisabled(),!price);
  assert.equal(await form.getByRole('heading',{name:'Optional Valuation',exact:true}).isVisible(),valuation);
  assert.equal(await field('replacementValue').isDisabled(),!valuation);
  assert.equal(await form.locator('[data-insurance-edit]').isVisible(),valuation);
 };
 // Add and Edit share the same compact journal and a separate final log.
 const checkEditorSpacing=async()=>{
  await field('price').focus();
  const journal=form.getByRole('region',{name:'Reading Journal',exact:true});
  const logPanel=form.getByRole('region',{name:'Reading History',exact:true});
  assert(await journal.isVisible()&&await logPanel.isVisible());
  assert.deepEqual(await journal.locator('h3,label,button').allTextContents(),
   ['Reading Journal','Reading Status','Total Pages','Current Page','Date Started','Date Finished','Enter Reading Session','My Thoughts & Feelings','Favorite Quotes']);
  assert.deepEqual(await journal.locator('select,input,button,textarea').evaluateAll(nodes=>nodes.map(n=>n.name||n.id)),
   ['status','pages','currentPage','started','finished','addReading','notes','quotes']);
  assert.ok(await journal.evaluate(panel=>{
   const boxes=['[name=status]','[name=pages]','[name=currentPage]','#started','#finished'].map(q=>panel.querySelector(q).getBoundingClientRect());
   const [status,total,current,start,finish]=boxes;
   const close=(a,b)=>Math.abs(a-b)<1;
   return total.width>0&&close(total.width,current.width)&&close(total.top,current.top)&&
    close(total.left,start.left)&&close(current.right,finish.right)&&close(current.left,finish.left)&&
    close(total.left,status.left)&&close(current.right,status.right)&&status.bottom<total.top&&current.bottom<start.top;
  }),'Page counts must share a row and align with the date fields below');
  assert.equal(await logPanel.locator('h3 + #readingHistory').count(),1);
  assert.ok(await logPanel.evaluate(el=>el===el.closest('form').lastElementChild));
  for(const panel of [journal,logPanel]){
   const gap=await panel.evaluate(el=>el.getBoundingClientRect().top-el.previousElementSibling.getBoundingClientRect().bottom);
   assert.ok(gap>=11,'The journal and history must be separated from preceding fields, got '+gap+'px');
  }
  for(const selector of ['#f-title','#f-isbn','[name=format]','#book-price','#started','#finished','[name=notes]']){
   const metrics=await form.locator(selector).evaluate(el=>{
    const style=getComputedStyle(el);
    return {padding:parseFloat(style.paddingTop),font:parseFloat(style.fontSize),height:el.getBoundingClientRect().height};
   });
   assert.ok(metrics.padding<=8&&metrics.font>=16&&metrics.height>=40,selector+' should stay compact and readable '+JSON.stringify(metrics));
  }
 };
 const checkIdentifierControls=async(optional,audio)=>{
  assert.equal(await form.locator('.reading-page-row').isVisible(),!audio);
  for(const name of ['pages','currentPage'])assert.equal(await field(name).isDisabled(),audio);
  assert.equal(await form.locator('label[for="f-isbn"]').textContent(),optional?'ISBN (Optional)':'ISBN');
  assert.equal(await form.locator('label[for="f-edition"]').textContent(),audio?'Edition (Optional)':'Edition');
  const showASIN=['Audiobook','Kindle eBook'].includes(await field('format').inputValue());
  assert.equal(await field('noISBN').isVisible(),showASIN||!optional);
  assert.equal(await field('asin').isVisible(),showASIN);
  assert.equal(await field('asin').isEnabled(),showASIN);
  assert.equal(await form.locator('label[for="f-asin"]').isVisible(),showASIN);
  assert.ok(await form.evaluate(el=>{
   const f=el.elements;
   return f.format.nextElementSibling.htmlFor==='f-isbn'&&
    f.noISBN.closest('label').nextElementSibling.htmlFor==='f-asin'&&
    f.asin.closest('.asin-wrap').previousElementSibling.htmlFor==='f-asin'&&
    !el.querySelector('input[name="priority"]')&&!el.querySelector('select[name="priority"]');
  }));
  assert.equal(await field('noISBN').isChecked(),false);
  assert.equal(await field('isbn').isEnabled(),true);
 };
 const submit=async()=>{await answer('Still Reading');await log.waitFor({state:'detached'})};
 assert.deepEqual(await page.evaluate(()=>[
  bookCompletionPercent({format:'Paperback',currentPage:499,pages:500}),
  bookCompletionPercent({format:'eBook',currentPage:499,pages:500}),
  bookCompletionPercent({format:'Audiobook',listeningMinutes:499,durationMinutes:500}),
  bookCompletionPercent({format:'Audiobook',listeningPercent:99.99}),
  bookCompletionPercent({format:'Audiobook',listeningMinutes:500,durationMinutes:500}),
  listeningText(500,499,null),listeningText(null,null,76.89),mergeFieldDisplay('listeningPercent',83.75)
 ]),[99,99,99,99,100,'8 hr 19 min · 99%','76%','83%']);
 await page.evaluate(()=>{books[0].listeningPercent=45.87});
 await open();assert.deepEqual(await position(),['','','45']);
 await submit();assert.equal(await page.evaluate(()=>books[0].listeningPercent),45.87);
 await open();
 await field('listeningPercent').fill('50');
 assert.deepEqual(await position(),['','','50']);
 await submit();
 await page.evaluate(()=>{books[0].pages=350;books[0].currentPage=100});
 await edit();
 await checkIdentifierControls(true,true);
 for(const name of ['pages','currentPage'])assert.equal(await field(name).isVisible(),false);
 await prices(true,false);
 await field('price').fill('12.50');
 await field('narrator').fill('Example Narrator');
 await field('isbn').fill('9780306406157');
 await field('asin').fill('B012345678');
 await field('durationMins').fill('244');await field('durationMins').blur();
 assert.deepEqual(await values('durationHours','durationMins'),['4','4']);
 assert.deepEqual(await position(),['2','2','50']);
 await verifyLiveProgress(form);
 await save();
 const details=()=>page.locator('.book-detail-list').innerText();
 const detailLabels=()=>page.locator('.community-rating + .book-detail-list dt').allTextContents();
 assert.deepEqual((await detailLabels()).slice(0,3),['Reading Status','ISBN','ASIN']);
 assert.match(await details(),/B012345678/);
 assert.match(await details(),/Reading Progress/);
 assert.match(await details(),/Purchase Price/);
 assert.doesNotMatch(await details(),/No ISBN Issued/);
 assert.equal(await page.evaluate(()=>books[0].noISBN),false);
 assert.doesNotMatch(await details(),/Replacement Cost|Market Value|Original Retail Price/);
 assert.equal(await page.locator('.insurance-evidence').count(),0);
 assert.match(await details(),/2 hr 2 min · 50%/);assert.match(await details(),/4 hr 4 min/);
 assert.doesNotMatch(await details(),/Pages|Current Page/);
 assert.ok(await page.evaluate(()=>!('pages' in books[0])&&!('currentPage' in books[0])));
 await page.evaluate(()=>closeModal());
 await open();
 assert.deepEqual(await position(),['2','2','50']);
 await verifyLiveProgress(log);
 await field('listeningMins').fill('245');
 await answer('Still Reading');assert.ok(await log.isVisible());
 await field('listeningMins').fill('122');await field('listeningMins').blur();
 assert.deepEqual(await position(),['2','2','50']);
 await submit();
 assert.deepEqual(await page.evaluate(()=>[books[0].listeningMinutes,books[0].listeningPercent,bookCompletionPercent(books[0])]),[122,50,50]);
 await open();
 assert.deepEqual(await position(),['2','2','50']);
 await field('listeningPercent').fill('75');await submit();
 assert.ok(await page.evaluate(()=>books[0].listeningMinutes==null&&books[0].listeningPercent===75));
 await edit();assert.deepEqual(await position(),['3','3','75']);
 await field('format').selectOption({index:0});await prices(true,false);
 for(const format of ['Paperback','eBook','Kindle eBook']){
  await field('format').selectOption({label:format});
  await prices(true,format==='Paperback');
  // This copy already carries a saved ASIN. The generic eBook exemption is
  // independent of whether this format exposes an ASIN control.
  await checkIdentifierControls(format==='Kindle eBook'||format==='eBook',false);
  for(const name of ['pages','currentPage'])assert.ok(await field(name).isVisible());
  for(const name of ['durationHours','durationMins','listeningHours','listeningMins','narrator','listeningPercent'])assert.ok(await field(name).isDisabled()&&!await field(name).isVisible());
 }
 await field('pages').fill('240');await field('currentPage').fill('60');await save();
 assert.doesNotMatch(await details(),/Reading Progress|Narrator|Duration/);
 assert.ok(await page.evaluate(()=>!('durationMinutes' in books[0])&&!('narrator' in books[0])&&!('listeningPercent' in books[0])&&bookCompletionPercent(books[0])===25));
 await page.evaluate(()=>closeModal());
 assert.equal(await page.evaluate(()=>books[0].status),'Reading');
 await page.evaluate(()=>{openReading(today(),true)});
 await log.waitFor();
 await answer('Yes');
 assert.equal(await log.locator('input[type=number]').count(),1);
 assert.equal(await log.locator('input[type=number]').inputValue(),'60');
 await page.locator('dialog[open] [data-cancel]').click();
 await page.evaluate(()=>{Object.assign(books[0],{owned:true,price:'9.99',replacementValue:'19.99',signed:true,signedBy:'Example',shelf:'Private Shelf',condition:'Good',arc:true,firstEdition:true})});
 await edit();
 await field('format').selectOption({label:'Hardcover'});
 await prices(true,true);
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:800});
  for(const date of ['','2026-12-13']){
   await field('acquired').fill(date);
   const result=await field('acquired').evaluate(input=>{
    const field=input.getBoundingClientRect(),parent=input.parentElement,box=parent.getBoundingClientRect(),cs=getComputedStyle(parent);
    return [getComputedStyle(input).textAlign,field.left>=box.left+parseFloat(cs.paddingLeft)-1,
     field.right<=box.right-parseFloat(cs.paddingRight)+1,input.value];
   });
   assert.deepEqual(result,['left',true,true,date]);
  }
 }
 await page.setViewportSize({width:360,height:800});
 await field('owned').evaluate(el=>el.click());await prices(true,false);
 await checkEditorSpacing();
 await field('wishlist').evaluate(el=>el.click());await prices(false,false);
 await field('wishlist').evaluate(el=>el.click());await prices(true,false);
 await field('owned').evaluate(el=>el.click());await prices(true,true);
 await field('borrowed').evaluate(el=>el.click());await prices(false,false);
 for(const key of ['price','retailValue','replacementValue','valuationNotes','shelf','acquired','signed','firstEdition','arc']){
  assert.ok(!await field(key).isVisible()&&await field(key).isDisabled(),key);
 }
 await field('borrowedSource').fill('City Library');await save();
 assert.match(await details(),/City Library/);
 assert.doesNotMatch(await details(),/Price|Value|Replacement|Condition|Bookcase|Signed/);
 assert.equal(await page.locator('.insurance-evidence,.book-scroll .collectible-pill').count(),0);
 assert.ok(await page.evaluate(()=>!owned().length&&!physical().length&&books[0].price==='9.99'&&
  !libraryMatches(books[0],{mode:'all',valuation:'valued'})&&!libraryMatches(books[0],{mode:'all',valuation:'missing'})&&
  !libraryCsv(books).includes('Private Shelf')&&!libraryCsv(books).includes('19.99')));
 await page.evaluate(()=>{closeModal();editBook(null,{format:'Paperback',language:'English'})});
 await checkEditorSpacing();
 await checkIdentifierControls(false,false);
 await field('noISBN').check();
 await field('format').selectOption({label:'Audiobook'});
 assert.ok(await field('noISBN').isVisible()&&await field('isbn').isDisabled());
 await field('noISBN').uncheck();
 await checkIdentifierControls(true,true);
 await field('isbn').fill('9780306406157');
 await field('edition').fill('Unabridged');
 await field('format').selectOption({label:'eBook'});
 await checkIdentifierControls(false,false);
 await field('digitalPlatform').fill('Kindle+');await checkIdentifierControls(true,false);
 await field('digitalPlatform').fill('Kobo');await checkIdentifierControls(false,false);
 await field('format').selectOption({label:'Kindle eBook'});await checkIdentifierControls(true,false);
 await field('asin').fill('B012345678');
 await field('format').selectOption({label:'eBook'});await checkIdentifierControls(false,false);
 assert.equal(await form.evaluate(el=>new FormData(el).has('asin')),false);
 await field('format').selectOption({label:'Audiobook'});await checkIdentifierControls(true,true);
 assert.equal(await field('asin').inputValue(),'B012345678');
 await field('format').selectOption({label:'Hardcover'});await checkIdentifierControls(false,false);
 assert.deepEqual(await values('isbn','edition'),['9780306406157','Unabridged']);
 for(const [format,asin,show] of [['Kindle eBook','B012345678',true],['Audiobook','   ',false],['eBook','B012345678',false],['Paperback','B012345678',false]]){
  await page.evaluate(({format,asin})=>{closeModal();Object.assign(books[0],{format,asin,isbn:'9780306406157'});viewBook('a')},{format,asin});
  const labels=await detailLabels();
  assert.deepEqual(labels.slice(0,2),['Reading Status','ISBN']);
  assert.equal(labels.indexOf('ASIN'),show?2:-1);
  assert.ok(!labels.includes('Priority')&&!labels.includes('Condition'));
  assert.equal(await page.locator('#bookform [name=condition]').count(),0);
 }
 await page.evaluate(()=>{closeModal();editBook('a',{},true)});
 await checkIdentifierControls(false,false);
 await field('format').selectOption({label:'Kindle eBook'});
 await checkIdentifierControls(true,false);
 assert.equal(await field('asin').inputValue(),'B012345678');
 await field('noISBN').check();await field('asin').fill('B098765432');await save();
 assert.deepEqual((await detailLabels()).slice(0,3),['Reading Status','ISBN','ASIN']);
 assert.match(await details(),/No ISBN Issued/);
 assert.match(await details(),/B098765432/);
 assert.deepEqual(errors,[]);
 console.log('PASS',engine.name(),'Reading Progress updates in both directions before blur, validation, saved log, details and format switching');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
