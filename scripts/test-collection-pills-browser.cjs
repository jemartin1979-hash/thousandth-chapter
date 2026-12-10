const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const segment=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i);return src.slice(i,j)};
const themes=src.match(/^const themes=.*$/m)[0];
const fixture={id:'fixture',title:'Example',author:'Reader',format:'Hardcover',owned:true,status:'Reading',tbr:true,bookClub:true,signed:true,firstEdition:true,arc:true};
// Book Details now includes private evidence and valuation history. Exercise the
// real render/bind helpers so this isolated fixture stays aligned with the app.
const insurance=segment('const insuranceDocumentKinds=','function insuranceFilteredBooks(')+'\n'+segment('function insuranceAttachmentValid(','function validateInsuranceDocuments(')+'\n'+segment('function insuranceEvidenceSummary(','function bindInsuranceEditor(');
const code=insurance+'\n'+themes+'\n'+segment('function readableThemeForeground(','function applyRememberedTheme(')+'\n'+segment('function collectionPill(','function showList(').split('\n').filter(l=>!l.startsWith('function showList')).join('\n')+'\n'+segment('function connectedBookRow(','function libraryMatches(')+'\n'+segment('function viewBook(','\nfunction ');
const mock='const $=s=>document.querySelector(s),modal=$("#modal"),settings={},cloudReady=false,cloudUser=null,themeKeys=["--green","--gold","--paper","--ink","--card","--headerInk"];const books=['+JSON.stringify(fixture)+'];const esc=x=>String(x??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");const cover=()=>"<div class=\\"cover\\"></div>",ratingStars=()=>"",quarterRating=()=>0,bookDetailFields=()=>"",known=()=>false,signaturePhotoImage=()=>"",lendableCopy=()=>false,bookDialogLayout=()=>modal.showModal(),syncNativeStatusBar=()=>{},shareChoices=[["owned","Inventory"],["tbr","TBR"]];';
const measure=el=>{const css=getComputedStyle(el),r=el.getBoundingClientRect();return {bg:css.backgroundColor,fg:css.color,radius:parseFloat(css.borderTopLeftRadius),height:r.height,display:css.display}};
const lum=c=>c.match(/\d+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{
 const page=await browser.newPage({viewport:{width:390,height:760}});await page.setContent('<html><body><main id="app"><div id="list"></div><div id="shared"></div></main><dialog id="modal"></dialog></body></html>');
 await page.addStyleTag({content:css});await page.addScriptTag({content:mock+'\n'+code+'\nwindow.draw=(name)=>{applyTheme({theme:name},false);if(modal.open)modal.close();$("#list").innerHTML=bookRow(books[0]);$("#shared").innerHTML=connectedBookRow({...books[0],sourceName:"Shared reader"});viewBook("fixture")};window.themeNames=Object.keys(themes);'});
 for(const theme of await page.evaluate(()=>window.themeNames)){
  await page.evaluate(name=>window.draw(name),theme);
  const list=page.locator('#list .pill'),detail=page.locator('#modal .pill'),shared=page.locator('#shared .pill');
  assert.deepEqual(await list.allTextContents(),await detail.allTextContents(),theme+' identical collection badges');
  assert.ok((await detail.allTextContents()).includes('Currently Reading'));
  for(const group of [list,detail,shared]){const items=await group.evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {bg:s.backgroundColor,fg:s.color,radius:parseFloat(s.borderTopLeftRadius),height:r.height,display:s.display}}));assert.ok(items.length>=3);for(const i of items){assert.ok(i.height>0&&i.radius>=i.height/2&&['flex','inline-flex'].includes(i.display),theme+' filled oval '+JSON.stringify(i));assert.ok(contrast(i.bg,i.fg)>=4.5,theme+' badge text contrast');}}
  for(const group of [list,detail,shared]){for(const item of await group.filter({hasText:/Signed Copy|First Edition|^ARC$/}).all()){const v=await item.evaluate(measure);assert.equal(v.bg,'rgb(233, 209, 155)');assert.equal(v.fg,'rgb(73, 51, 17)')}}
  const a=await list.first().evaluate(measure),b=await detail.first().evaluate(measure);assert.equal(a.bg,b.bg);assert.equal(a.fg,b.fg);
  const surfaces=await page.evaluate(()=>[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.querySelector('#modal')).backgroundColor,getComputedStyle(document.querySelector('#list .book')).backgroundColor]);for(const surface of surfaces)assert.ok(a.bg!==surface,theme+' badge fill must differ from the underlying surface');
 }
 console.log('PASS '+engine.name()+': same filled collection pills across library, details and shared library, all built-in themes');
}finally{await browser.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
