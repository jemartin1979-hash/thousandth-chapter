const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const buttons=[...src.matchAll(/<button\b([^>]*)>([^<]*(?:\bSave\b|\bApply\b|\bOK\b)[^<]*)<\/button>/gi)];
assert.ok(buttons.length>=22);
for(const [,attrs,label] of buttons)assert.match(attrs,/\bdata-confirm-action\b/,label);
const themeSource=src.match(/^const themes=.*$/m)[0];
const themes=new Function(themeSource+';return themes')();
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{
 const page=await browser.newPage({viewport:{width:390,height:740}});
 try{
  await page.setContent('<html><body><main id="app"><div class="profile-edit-footer"><button data-confirm-action data-save>Save</button><button class="secondary">Close</button></div><button id="directApply" class="primary" data-confirm-action>Apply</button><button id="plain" data-confirm-action>OK</button><fieldset id="pushCategories"><div class="notification-apply-row"><button id="inherited" class="primary" data-confirm-action>Apply</button></div></fieldset><dialog open><button id="popup" data-confirm-action>Save &amp; Finish</button><button class="danger" id="danger">Delete</button></dialog></main></body></html>');
  await page.addStyleTag({content:css});
  for(const [name,colors] of [...Object.entries(themes),['Custom',['#000000','#ff00cc','#222222','#ffffff','#333333','#ffffff']]]){
   await page.evaluate(colors=>{['--green','--gold','--paper','--ink','--card','--headerInk'].forEach((k,i)=>document.documentElement.style.setProperty(k,colors[i]))},colors);
   const target=page.locator('button[data-confirm-action]'),fill=()=>target.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));
   assert.deepEqual(await fill(),Array(5).fill('rgb(33, 122, 61)'),name+' enabled confirmation colors');
   await target.evaluateAll(nodes=>nodes.forEach(n=>n.disabled=true));assert.ok((await fill()).every(c=>c!=='rgb(33, 122, 61)'),name+' muted disabled state');
   await target.evaluateAll(nodes=>nodes.forEach(n=>n.disabled=false));assert.deepEqual(await fill(),Array(5).fill('rgb(33, 122, 61)'));
   await page.locator('#pushCategories').evaluate(el=>el.disabled=true);assert.notEqual(await page.locator('#inherited').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(33, 122, 61)',name+' disabled fieldset');
   await page.locator('#pushCategories').evaluate(el=>el.disabled=false);
   assert.equal(await page.locator('#danger').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(165, 44, 54)');
  }
  console.log('PASS '+engine.name()+': literal green confirmation actions across all built-in themes and custom, including muted disabled controls and unchanged destructive actions');
 }finally{await page.close()}
}finally{await browser.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
