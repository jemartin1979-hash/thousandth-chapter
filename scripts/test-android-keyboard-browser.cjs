const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
  const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
  await page.route('https://library.test/**',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://library.test/');
  await page.addStyleTag({content:css});
  await page.evaluate(()=>{window.Capacitor={isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{}};document.querySelector('#testingNotice')?.remove()});
  await page.addScriptTag({content:src.slice(0,src.lastIndexOf('acknowledgeTestingNotice().then('))});
  await page.evaluate(()=>{books=[{id:'test',title:'Keyboard example',format:'Hardcover',owned:true,readings:[]}];editBook('test',{},true)});
  const input=page.locator('textarea[name=notes]');
  await input.focus();await input.fill('Typing remains visible');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ttc-android-ime',{detail:{height:350,keyboard:true}})));
  await page.waitForFunction(()=>document.documentElement.classList.contains('android-ime-open'));
  await page.waitForTimeout(300);
  const visible=await input.evaluate(el=>{const sc=el.closest('.book-scroll').getBoundingClientRect(),b=el.getBoundingClientRect();return b.top>=sc.top-2&&b.top<sc.bottom-20});
  assert.ok(visible,'Focused notes remain within the scroll viewport');
  assert.equal(await input.inputValue(),'Typing remains visible');
  const top=await page.locator('.book-actions').boundingBox();assert.ok(top.y>=0&&top.y+top.height<350);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('ttc-android-ime',{detail:{height:740,keyboard:false}})));
  await page.waitForFunction(()=>!document.documentElement.classList.contains('android-ime-open'));
  assert.equal(await input.inputValue(),'Typing remains visible');
  await page.evaluate(()=>{closeModal();document.querySelector('#app').innerHTML='<div style="height:900px"></div><textarea id="lower"> </textarea>';document.querySelector('#lower').focus();window.dispatchEvent(new CustomEvent('ttc-android-ime',{detail:{height:330,keyboard:true}}))});
  await page.waitForTimeout(350);
  assert.ok(await page.locator('#lower').evaluate(el=>{const b=el.getBoundingClientRect(),r=el.closest('#android-scroll-shell').getBoundingClientRect();return b.top>=r.top-2&&b.bottom<=r.bottom+2}));
  console.log('PASS: Android short keyboard viewport, editor header, multiline text and non-modal form scrolling');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
