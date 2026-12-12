const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const part=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
(async()=>{for(const engine of [chromium,webkit]){
const browser=await engine.launch();
try{const page=await browser.newPage({viewport:{width:390,height:740}});
try{await page.setContent('<main id="app"><div class="dash-shelf" style="width:300px"></div><button id="outside">Outside</button><div id="isbn"></div></main>');
await page.addStyleTag({content:css});
await page.addScriptTag({content:part('function startHomeGlide(','function populateHomeShelves(')+part('function attachISBNScanIcon(','function scanIntoIsbn(')+part('function bindISBNIndicator(','function editBook(')+'\nconst validISBN=s=>s==="9780306406157",cleanISBN=s=>s.replace(/[^0-9X]/g,"");function scanIntoIsbn(){}'});
await page.evaluate(()=>{const shelf=document.querySelector('.dash-shelf');
shelf.innerHTML=Array.from({length:12},(_,i)=>'<button class="dash-book" style="width:86px;flex:none"><span>'+(i%2?'A Very Long Book Title That Must Wrap Onto Three Lines':'Book '+i)+'</span></button>').join('');
startHomeGlide(shelf);
const input=document.createElement('input');input.value='9780306406157';
document.querySelector('#isbn').append(input);bindISBNIndicator(input);attachISBNScanIcon(input)});
assert.equal(await page.locator('.ttc-glide-group').count(),2);
const sizes=await page.locator('.ttc-glide-group').first().locator('.dash-book').evaluateAll(els=>els.map(e=>({w:e.getBoundingClientRect().width,h:e.querySelector('span').getBoundingClientRect().height})));
assert.ok(sizes.every(x=>Math.abs(x.w-sizes[0].w)<1&&Math.abs(x.h-sizes[0].h)<1),'Fixed-width carousel and uniform three-line title slots');
// Automatic movement uses a fractional transform. Native scroll offsets take
// over only while the reader interacts with the row.
const shelf=page.locator('.dash-shelf'),card=shelf.locator('.dash-book').first();
const left=()=>card.evaluate(e=>e.getBoundingClientRect().left);
const expectMovement=async start=>page.waitForFunction(
 x=>document.querySelector('.dash-book').getBoundingClientRect().left<x-2,start,{timeout:3500});
await expectMovement(await left());
assert.equal(await shelf.evaluate(e=>e.scrollLeft),0);
await card.click({force:true});
assert.equal(await page.locator('.dash-shelf.ttc-gliding').count(),0);
const paused=await left();
assert.ok(await shelf.evaluate(e=>e.scrollLeft>0),'Touch takes over at the visible position');
await page.waitForTimeout(160);
assert.ok(Math.abs(await left()-paused)<0.1,'Cards remain stationary while paused');
await page.locator('#outside').click();
assert.equal(await page.locator('.dash-shelf.ttc-gliding').count(),1);
await expectMovement(paused);
assert.equal(await shelf.evaluate(e=>e.scrollLeft),0);
const box=await page.evaluate(()=>{
 const a=document.querySelector('#isbn input').getBoundingClientRect(),b=document.querySelector('#isbn .isbn-input-mark').getBoundingClientRect(),c=document.querySelector('#isbn .ttc-isbn-scan').getBoundingClientRect();
 return {a:a.y+a.height/2,b:b.y+b.height/2,c:c.y+c.height/2,mark:b.x,button:c.x}});
assert.ok(Math.abs(box.a-box.b)<=2&&Math.abs(box.a-box.c)<=2&&box.mark<box.button,JSON.stringify(box));
assert.equal(await page.locator('.isbn-input-mark').textContent(),'✓');
console.log('PASS '+engine.name()+': carousel pause and resume; ISBN indicator/scanner alignment');
}finally{await page.close()}}finally{await browser.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
