const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const actions=src.match(/<div class="row notification-apply-row">.*?<\/div>/)[0];
assert.match(actions,/class="primary" id="restoreAlertDefaults"/);
assert.match(actions,/class="primary" id="applyAlertPreferences" disabled/);
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{for(const width of [320,360,390,768]){
 const page=await browser.newPage({viewport:{width,height:650}});
 try{
  await page.setContent('<html><body><main><section class="card"><fieldset id="pushCategories">'+actions+'</fieldset><button type="button" class="primary" id="otherPrimary" data-confirm-action>Save</button></section></main></body></html>');
  await page.addStyleTag({content:css});
  for(const [fill,ink,paper,card] of [['#183b28','#fff0d0','#f3ead6','#f8efd9'],['#69528e','#ffffff','#f7efff','#fffaff'],['#25243b','#ffffff','#222335','#303149']]){
   await page.evaluate(([fill,ink,paper,card])=>{const d=document.documentElement;for(const [k,v] of Object.entries({'--green':fill,'--headerInk':ink,'--ttc-button-foreground':ink,'--paper':paper,'--card':card}))d.style.setProperty(k,v);document.querySelector('#applyAlertPreferences').disabled=false;},[fill,ink,paper,card]);
   const g=await page.evaluate(()=>{const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right}};const row=document.querySelector('.notification-apply-row'),a=document.querySelector('#restoreAlertDefaults'),b=document.querySelector('#applyAlertPreferences'),p=document.querySelector('#otherPrimary');const theme=getComputedStyle(document.documentElement).getPropertyValue('--green').trim();const expected='rgb('+theme.slice(1).match(/../g).map(x=>parseInt(x,16)).join(', ')+')';return {row:rect(row),parent:rect(row.parentElement),a:rect(a),b:rect(b),colors:[a,b,p].map(e=>getComputedStyle(e).backgroundColor),expected};});
   assert.ok(Math.abs(g.a.y-g.b.y)<=1&&Math.abs(g.a.h-g.b.h)<=1&&Math.abs(g.a.w-g.b.w)<=1,JSON.stringify(g));
   assert.ok(Math.abs((g.a.x+g.b.right)/2-(g.parent.x+g.parent.w/2))<=2,JSON.stringify(g));
   assert.ok(g.b.x-g.a.right>=9&&g.b.right<=g.parent.right+1,JSON.stringify(g));
   assert.deepEqual(g.colors,[g.expected,'rgb(33, 122, 61)','rgb(33, 122, 61)']);
   await page.evaluate(()=>document.querySelector('#applyAlertPreferences').disabled=true);
   assert.equal(await page.locator('#applyAlertPreferences').isEnabled(),false);
   assert.notEqual(await page.locator('#applyAlertPreferences').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(33, 122, 61)');
   await page.evaluate(()=>document.querySelector('#applyAlertPreferences').disabled=false);
   assert.equal(await page.locator('#applyAlertPreferences').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(33, 122, 61)');
  }
 }finally{await page.close()}
 }}finally{await browser.close()}}console.log('PASS: notification actions equal-size, centered and on one row; literal green enabled confirmation colors at phone and tablet widths')})().catch(e=>{console.error(e);process.exitCode=1});
