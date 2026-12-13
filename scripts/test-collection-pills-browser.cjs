const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const segment=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i);return src.slice(i,j)};
const themes=src.match(/^const themes=.*$/m)[0];
const fixture={id:'fixture',title:'Example',author:'Reader',rating:4.25,format:'Hardcover',owned:true,lendable:true,status:'Reading',currentPage:72,pages:100,tbr:true,bookClub:true,signed:true,firstEdition:true,arc:true};
// Book Details now includes private evidence and valuation history. Exercise the
// real render/bind helpers so this isolated fixture stays aligned with the app.
const insurance=segment('const insuranceDocumentKinds=','function insuranceFilteredBooks(')+'\n'+segment('function insuranceAttachmentValid(','function validateInsuranceDocuments(')+'\n'+segment('function insuranceEvidenceSummary(','function bindInsuranceEditor(');
const ratingHelpers=segment('function quarterRating(','function coverCrop(');
const ratingEditorMarkup=segment('<label class="personal-rating-label">','<label>Reading Status</label>');
const ratingEditorBinding=segment('function stars(){','let readingIndex=');
const lendingBadge=src.match(/^const media=.*$/m)[0]+'\n'+segment('function lendableCopy(','function loanActions(');
const coverHelpers=segment('function hasBookCover(', 'function cover(')+segment('function bookDetailsCover(', 'function viewBook(');
const code=segment('const ownershipFields=', 'function syncOwnership(')+coverHelpers+'\n'+lendingBadge+'\n'+ratingHelpers+'\n'+insurance+'\n'+themes+'\n'+segment('function readableThemeForeground(','function applyRememberedTheme(')+'\n'+segment('function bookCompletionPercent(','function homeBookProgress(')+segment('const badgeSymbols=','function showList(').split('\n').filter(l=>!l.startsWith('function showList')).join('\n')+'\n'+segment('function connectedBookRow(','function libraryMatches(')+'\n'+segment('function viewBook(','\nfunction ');
const mock='const $=s=>document.querySelector(s),modal=$("#modal"),settings={},cloudReady=false,cloudUser=null,themeKeys=["--green","--gold","--paper","--ink","--card","--headerInk"];const books=['+JSON.stringify(fixture)+'];const esc=x=>String(x??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");const cover=()=>"<div class=\\"cover\\"></div>",bookDetailFields=()=>"",known=()=>false,signaturePhotoImage=()=>"",bookDialogLayout=()=>modal.showModal(),syncNativeStatusBar=()=>{},shareChoices=[["owned","Inventory"],["tbr","TBR"]];';
const measure=el=>{const css=getComputedStyle(el),r=el.getBoundingClientRect();return {bg:css.backgroundColor,fg:css.color,radius:parseFloat(css.borderTopLeftRadius),height:r.height,display:css.display}};
const lum=c=>c.match(/\d+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
const ratingLabelLayout=el=>{const score=el.querySelector('.personal-rating-number'),prefix=document.createRange();prefix.selectNode(el.firstChild);const label=prefix.getBoundingClientRect(),value=score.getBoundingClientRect();return {text:el.textContent,inline:value.left>=label.right-1&&Math.abs(value.top-label.top)<=2}};
const badgeGroups=['#list .collection-pill-group','#modal .collection-pill-group','#shared .collection-pill-group'];
const badgeLayout=el=>{const regular=el.querySelector('.collection-pill-row:not(.collectible-pill-row)'),special=el.querySelector('.collectible-pill-row'),r=regular.getBoundingClientRect(),s=special?.getBoundingClientRect();return {below:!s||s.top>=r.bottom+3,rows:el.children.length,regularLines:new Set([...regular.children].map(p=>Math.round(p.getBoundingClientRect().top))).size,emptySpace:el.getBoundingClientRect().height-r.height,overflow:el.scrollWidth-el.clientWidth}};
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{
 const page=await browser.newPage({viewport:{width:390,height:760}});await page.setContent('<html><body><main id="app"><div id="list"></div><div id="shared"></div></main><dialog id="modal"></dialog></body></html>');
 await page.addStyleTag({content:css});await page.addScriptTag({content:mock+'\n'+code+'\nwindow.draw=(name)=>{applyTheme({theme:name},false);if(modal.open)modal.close();$("#list").innerHTML=bookRow(books[0]);$("#shared").innerHTML=connectedBookRow({...books[0],sourceName:"Shared reader"});viewBook("fixture")};window.themeNames=Object.keys(themes);window.drawRatingEditor=value=>{modal.innerHTML='+JSON.stringify('<form id="bookform">'+ratingEditorMarkup+'</form>')+';if(!modal.open)modal.showModal();let rating=quarterRating(value),lastStar=0,dirty=false;'+ratingEditorBinding+';window.ratingEditorState=()=>({rating,lastStar,dirty})};'});
 for(const theme of await page.evaluate(()=>window.themeNames)){
  await page.evaluate(name=>window.draw(name),theme);
  const hero=await page.locator('.detail-hero').evaluate(el=>{const c=el.firstElementChild.getBoundingClientRect(),i=el.querySelector('.detail-identity'),r=i.getBoundingClientRect(),label=i.querySelector('.detail-identity-label'),title=i.querySelector('h2'),author=i.querySelector('p');return {right:r.left>=c.right,center:getComputedStyle(i).textAlign,labels:[...i.querySelectorAll('.detail-identity-label')].map(e=>e.textContent),title:title.textContent,author:author.textContent,enlarged:parseFloat(getComputedStyle(title).fontSize)>parseFloat(getComputedStyle(label).fontSize)&&parseFloat(getComputedStyle(author).fontSize)>parseFloat(getComputedStyle(label).fontSize),badgeBelow:el.nextElementSibling.classList.contains('detail-badges')}});
  assert.ok(hero.right&&hero.center==='center'&&hero.enlarged&&hero.badgeBelow,theme+' cover and centered enlarged identity '+JSON.stringify(hero));assert.deepEqual(hero.labels,['Title:','Author:']);assert.equal(hero.title,'Example');assert.equal(hero.author,'Reader');
  const personal=await page.locator('.detail-rating h3').evaluate(ratingLabelLayout);
  assert.equal(personal.text,'Personal Rating: 4.25 / 5.00');assert.ok(personal.inline,theme+' Details score beside its label');
  const community=page.locator('.detail-rating + .community-rating');
  assert.equal(await community.locator('h3').textContent(),'Community Rating: Not Available Yet');
  assert.equal(await community.locator('p').textContent(),'Community ratings are coming soon. An average will appear after at least 5 different readers contribute a rating.');
  if(theme==='Lavender')assert.equal(await page.locator('.detail-rating .star-strip').evaluate(el=>getComputedStyle(el).color),'rgb(105, 82, 142)','Details retains dark Lavender rating icons');
  const list=page.locator('#list .pill'),detail=page.locator('#modal .pill'),shared=page.locator('#shared .pill');
  assert.deepEqual(await list.allTextContents(),await detail.allTextContents(),theme+' identical collection badges');
  const progress=page.locator('#modal .activity-badge');
  assert.equal(await progress.textContent(),'Reading72%');
  const sizing=await progress.evaluate(el=>({label:parseFloat(getComputedStyle(el).fontSize),percent:parseFloat(getComputedStyle(el.querySelector('small')).fontSize),fill:el.style.getPropertyValue('--book-percent')}));
  assert.ok(sizing.percent<=sizing.label);assert.equal(sizing.fill,'72%');
  assert.ok((await detail.allTextContents()).includes('Lendable'));assert.ok(!(await detail.allTextContents()).includes('Lendable copy'));
  for(const selector of badgeGroups){
   const group=page.locator(selector),layout=await group.evaluate(badgeLayout);assert.ok(layout.below&&layout.rows===2&&layout.overflow<=1,theme+' collectible row follows all regular badges without overflow');
   assert.deepEqual(await group.locator('.collectible-pill-row .pill').allTextContents(),['Signed Copy','First Edition','ARC']);
   const icons=await group.locator('.first-edition-pill svg,.arc-pill svg').evaluateAll(nodes=>nodes.map(el=>({hidden:el.getAttribute('aria-hidden'),focusable:el.getAttribute('focusable'),width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,em:parseFloat(getComputedStyle(el).fontSize),stroke:getComputedStyle(el).stroke,color:getComputedStyle(el.parentElement).color})));
   assert.equal(icons.length,2);for(const icon of icons){assert.equal(icon.hidden,'true');assert.equal(icon.focusable,'false');assert.ok(Math.abs(icon.width-icon.em*1.16)<0.1);assert.equal(icon.height,icon.width);assert.equal(icon.stroke,icon.color)}
  }
  for(const group of [list,detail,shared]){const items=await group.evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {active:el.classList.contains('activity-badge'),fill:s.backgroundImage,bg:s.backgroundColor,fg:s.color,radius:parseFloat(s.borderTopLeftRadius),height:r.height,display:s.display}}));assert.ok(items.length>=3);for(const i of items){assert.ok(i.height>0&&i.radius>=i.height/2&&['flex','inline-flex'].includes(i.display),theme+' filled oval '+JSON.stringify(i));if(i.active){
    assert.match(i.fill,/linear-gradient/);
    for(const stop of ['rgb(255, 240, 161)','rgb(255, 255, 255)']){
     assert.ok(i.fill.includes(stop));assert.ok(contrast(stop,i.fg)>=4.5,theme+' progress text contrast');
    }
   }else assert.ok(contrast(i.bg,i.fg)>=4.5,theme+' badge text contrast');}}
  for(const group of [list,detail,shared]){for(const item of await group.filter({hasText:/Signed Copy|First Edition|^ARC$/}).all()){const v=await item.evaluate(measure);assert.equal(v.bg,'rgb(255, 228, 164)');assert.equal(v.fg,'rgb(73, 51, 17)')}}
  const a=await list.first().evaluate(measure),b=await detail.first().evaluate(measure);assert.equal(a.bg,b.bg);assert.equal(a.fg,b.fg);
  const surfaces=await page.evaluate(()=>[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.querySelector('#modal')).backgroundColor,getComputedStyle(document.querySelector('#list .book')).backgroundColor]);for(const surface of surfaces)assert.ok(a.bg!==surface,theme+' badge fill must differ from the underlying surface');
 }
 for(const width of [320,768]){
  await page.setViewportSize({width,height:760});await page.evaluate(()=>window.draw('Lavender'));
  for(const selector of badgeGroups){const layout=await page.locator(selector).evaluate(badgeLayout);assert.ok(layout.below&&layout.overflow<=1,width+'px badges wrap without mixing rows or overflowing');if(width===768)assert.equal(layout.regularLines,1,'Regular badges stay on one line when space permits')}
 }
 await page.evaluate(()=>{Object.assign(books[0],{signed:false,firstEdition:false,arc:false});window.draw('Lavender')});
 for(const selector of badgeGroups){const group=page.locator(selector),layout=await group.evaluate(badgeLayout);assert.equal(await group.locator('.collectible-pill-row').count(),0);assert.equal(layout.rows,1);assert.ok(Math.abs(layout.emptySpace)<=1,'No empty special-badge row or reserved gap')}
 await page.setViewportSize({width:390,height:760});
 for(const theme of ['Lavender','Midnight']){
  await page.evaluate(name=>{applyTheme({theme:name},false);window.drawRatingEditor(5)},theme);
  const label=page.locator('.personal-rating-label'),score=page.locator('#personalRatingValue');
  const personal=await label.evaluate(ratingLabelLayout);assert.equal(personal.text,'Personal Rating: 5.00 / 5.00');assert.ok(personal.inline,theme+' editor score beside its label');
  assert.deepEqual(await page.evaluate(()=>window.ratingEditorState()),{rating:5,lastStar:0,dirty:false},'Opening a rating does not dirty the editor');
  if(theme==='Lavender')assert.equal(await page.locator('#rating .star-strip').evaluate(el=>getComputedStyle(el).color),'rgb(105, 82, 142)','Editor retains dark Lavender rating icons');
  await page.locator('[data-rating-star="4"]').click();assert.equal(await score.textContent(),'4.00 / 5.00');
  await page.locator('[data-rating-star="4"]').click();assert.equal(await score.textContent(),'3.75 / 5.00');
  assert.deepEqual(await page.evaluate(()=>window.ratingEditorState()),{rating:3.75,lastStar:4,dirty:true},'Quarter changes still dirty the editor');
  await page.getByRole('button',{name:'Clear Rating',exact:true}).click();assert.equal(await score.textContent(),'0.00 / 5.00');
  assert.deepEqual(await page.evaluate(()=>window.ratingEditorState()),{rating:0,lastStar:0,dirty:true},'Clear resets rating and cycle state while preserving dirty state');
  await page.locator('[data-rating-star="4"]').click();assert.equal(await score.textContent(),'4.00 / 5.00','First selection after Clear starts at a full book');
  await page.evaluate(()=>window.drawRatingEditor(0));assert.equal(await score.textContent(),'0.00 / 5.00');assert.equal(await page.evaluate(()=>window.ratingEditorState().dirty),false,'New book rating starts clean');
 }
 console.log('PASS '+engine.name()+': matching filled badges with separate collectible rows, decorative icons and Lendable text; responsive wrapping with no empty row; inline personal scores, truthful Community Rating status, quarter/clear behavior and dark Lavender rating icons');
}finally{await browser.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
