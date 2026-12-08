const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const css=fs.readFileSync('style.css','utf8'),src=fs.readFileSync('app.js','utf8');
assert(src.includes('data-series-cancel'));assert(src.includes('editor-action-bar row'));
(async()=>{for(const engine of [chromium,webkit]){const browser=await engine.launch();try{for(const width of [320,390,768]){const page=await browser.newPage({viewport:{width,height:650}});try{
await page.setContent('<html><body><main><section class="card"><div class="row"><button id="save">Save</button><button id="close" class="secondary">Close</button><button class="danger">Remove</button><button disabled>Apply</button></div></section><dialog id="editor"><form><h2>Editor</h2>'+('<label>Title<input value="A Book"></label>'.repeat(30))+'<div class="editor-action-bar row" data-edit-actions><button type="submit">Save</button><button type="button" class="secondary">Cancel</button></div></form></dialog></main></body></html>');
await page.addStyleTag({content:css});
const result=await page.evaluate(()=>{const a=document.querySelector('#save'),b=document.querySelector('#close'),r=a.getBoundingClientRect(),q=b.getBoundingClientRect(),p=getComputedStyle(a,'::before'),t=getComputedStyle(a);return {height:r.height,font:parseFloat(t.fontSize),face:r.height-parseFloat(p.top)-parseFloat(p.bottom),border:p.borderTopWidth,gap:q.left-r.right+parseFloat(p.left)+parseFloat(p.right),secondary:getComputedStyle(b,'::before').borderTopWidth}});
assert(result.height>=44&&result.font===14,JSON.stringify(result));assert(result.face>=24&&result.face<=28,JSON.stringify(result));assert.equal(result.border,'1px');assert.equal(result.secondary,'1px');assert(result.gap>=8,JSON.stringify(result));
await page.evaluate(()=>document.querySelector('#editor').showModal());
const bar=page.locator('[data-edit-actions]');let box=await bar.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=650,'initial actions must be visible');
await page.evaluate(()=>{const d=document.querySelector('#editor');d.scrollTop=d.scrollHeight});box=await bar.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=650,'actions visible after scroll');
}finally{await page.close()}}}finally{await browser.close()}}console.log('Compact button face, spacing and sticky editor checks passed')})().catch(e=>{console.error(e);process.exitCode=1});
