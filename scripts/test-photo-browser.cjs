// Run from the release checkout after installing Playwright and its two browsers.
// This test opens the shipping photo editor without contacting Firebase or a camera.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium, webkit} = require('playwright');
const app = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const start = app.indexOf('function validQuad('), end = app.indexOf('function nativeBookCamera()', start);
assert.ok(start > 0 && end > start, 'Could not find the release photo editor');
const editor = app.slice(start, end);
const samplePoints = [[.08,.08],[.92,.08],[.08,.92],[.92,.92],[.5,.5]];
const closeRGB = (actual,target,tolerance) => actual.every((v,i)=>Math.abs(v-target[i])<=tolerance);

async function openPhoto(page) {
  await page.evaluate(() => { window.photoResult = editBookPhoto(window.testPhoto, document.querySelector('form'), false); });
  await page.getByRole('button', {name:'Use Crop', exact:true}).waitFor();
}

async function checkBookPhotoPicker(browser) {
  const page=await browser.newPage({viewport:{width:320,height:640},isMobile:true,hasTouch:true});
  try {
    const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    await page.route('https://library.test/**',route=>route.request().resourceType()==='document' ?
      route.fulfill({contentType:'text/html',body:html}) : route.abort());
    await page.goto('https://library.test/');
    await page.addStyleTag({content:css});
    await page.addScriptTag({content:app.slice(0,app.lastIndexOf('acknowledgeTestingNotice().then('))});
    const errors=[];
    page.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss()});
    const original = await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=90;canvas.height=120;
      const ctx=canvas.getContext('2d');ctx.fillStyle='navy';ctx.fillRect(0,0,90,120);
      const cover=canvas.toDataURL('image/png');
      books=[{id:'known',title:'Original book',cover,owned:true,readings:[]}];
      editBook('known',{},true);
      return cover;
    });
    const choose=page.getByRole('button',{name:'Choose Cover Photo',exact:true});
    const take=page.getByRole('button',{name:'Take Cover Photo',exact:true});
    await page.getByRole('button',{name:'Set Cover Photo',exact:true}).click();
    await choose.waitFor();
    const boxes=await Promise.all([take.boundingBox(),choose.boundingBox()]);
    assert.ok(Math.abs(boxes[0].x-boxes[1].x)<1 && boxes[1].y>=boxes[0].y+boxes[0].height,
      'Both actions stack to the right of the cover at 320px');
    assert.equal(await page.locator('#photo').isVisible(),false);
    assert.equal(await page.getByLabel('Or Paste a Cover Image URL',{exact:true}).getAttribute('id'),'coverURL');
    await page.evaluate(()=>{
      window.originalCatalogImagePixels=catalogImagePixels;
      catalogImagePixels=async source=>{await new Promise(resolve=>window.releaseExistingCover=resolve);return window.originalCatalogImagePixels(source);};
    });
    const existingCrop=page.getByRole('button',{name:'Crop Existing Photo',exact:true});
    await existingCrop.click();
    const loading=page.getByRole('dialog',{name:'Cover Photo',exact:true}).locator('.book-photo-loading');
    await loading.waitFor({state:'visible'});
    assert.ok(await existingCrop.isDisabled());
    assert.equal(await loading.getAttribute('role'),'status');
    assert.equal(await existingCrop.getAttribute('aria-busy'),'true');
    const centered=await loading.evaluate(element=>{
      const r=element.getBoundingClientRect(),v=window.visualViewport;
      return {x:r.x+r.width/2,y:r.y+r.height/2,expectedX:(v?.offsetLeft||0)+(v?.width||innerWidth)/2,
        expectedY:(v?.offsetTop||0)+(v?.height||innerHeight)/2,width:r.width,height:r.height};
    });
    assert.ok(Math.abs(centered.x-centered.expectedX)<=1&&Math.abs(centered.y-centered.expectedY)<=1,
      'Loading indicator is centered in the visible phone viewport: '+JSON.stringify(centered));
    assert.ok(centered.width<=60&&centered.height<=60,'Loading indicator remains small.');
    await page.waitForFunction(()=>typeof window.releaseExistingCover==='function');
    await page.evaluate(()=>window.releaseExistingCover());
    const existingEditor=page.getByRole('dialog',{name:'Crop Book Cover',exact:true});
    await existingEditor.waitFor({state:'visible'});
    assert.equal(await page.locator('.book-photo-loading').count(),0,'Loading clears as the usable editor opens.');
    await existingEditor.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await page.locator('#coverPreview img').getAttribute('src'),original);
    await page.evaluate(()=>{catalogImagePixels=window.originalCatalogImagePixels;delete window.originalCatalogImagePixels;delete window.releaseExistingCover;});
    const source = await page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=180;canvas.height=250;
      const ctx=canvas.getContext('2d');ctx.fillStyle='tan';ctx.fillRect(0,0,180,250);
      ctx.fillStyle='teal';ctx.fillRect(32,32,120,176);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    async function pick(files) {
      const waiting=page.waitForEvent('filechooser');
      await choose.focus();await choose.press('Enter');
      const chooser=await waiting;
      assert.equal(await chooser.element().getAttribute('capture'),null);
      await chooser.setFiles(files);
    }
    const file={name:'gallery.png',mimeType:'image/png',buffer:Buffer.from(source,'base64')};
    const preview=page.locator('#coverPreview img');
    await pick([]);
    assert.equal(await preview.getAttribute('src'),original);
    await pick(file);
    const crop=page.getByRole('dialog',{name:'Crop Book Cover'});
    await crop.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await preview.getAttribute('src'),original);
    await page.getByRole('dialog',{name:'Cover Photo',exact:true}).getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.locator('#modal').isVisible(),false);
    assert.deepEqual(errors,[],'Canceling the native picker or crop should leave the book untouched');
    await page.evaluate(()=>editBook('known',{},true));
    await page.getByRole('button',{name:'Set Cover Photo',exact:true}).click();
    await pick(file);
    await crop.getByRole('button',{name:'Use Crop',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#coverPreview img')?.getAttribute('src').startsWith('data:image/jpeg'));
    assert.notEqual(await preview.getAttribute('src'),original);
    await page.getByLabel('Or Paste a Cover Image URL').fill('http://example.test/cover.jpg');
    await page.getByRole('button',{name:'Use Image URL'}).click();
    assert.deepEqual(errors,['Enter a direct HTTPS image URL.']);
    await page.getByRole('button',{name:'Apply Cover Photo',exact:true}).click();
    await page.evaluate(()=>{closeModal();editBook()});
    await page.getByRole('heading',{name:'Add Book'}).waitFor();
    assert.equal(await choose.isVisible(),false);
    await page.getByRole('button',{name:'Set Cover Photo',exact:true}).click();
    assert.equal(await choose.isVisible(),true);
  } finally {await page.close()}
}

async function smoke(engine, name) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({viewport:{width:320,height:640},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.setContent('<!doctype html><html class="native-ios native-app"><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body><dialog id="modal" class="book-dialog"><form></form></dialog></body></html>');
    // Desktop engines do not provide a phone notch. Resolve just the OS-supplied
    // inset values to fixture lengths, retaining the release layout rules for both engines.
    const insets={top:32,right:0,bottom:26,left:0};
    await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)(?:,\s*0px)?\)/g,(_,side)=>insets[side]+'px')});
    await page.addScriptTag({content:"const modal=document.getElementById('modal');modal.showModal();\n"+editor});
    await page.evaluate(async () => {
      const c=document.createElement('canvas');c.width=360;c.height=480;
      const g=c.getContext('2d');
      g.fillStyle='rgb(195,185,161)';g.fillRect(0,0,360,480);
      g.fillStyle='rgb(39,127,151)';g.fillRect(72,80,216,320);
      g.fillStyle='rgb(110,173,70)';g.fillRect(95,185,165,105);
      for(const [x,y,color] of [[.08,.08,'#cd5243'],[.92,.08,'#54a3d4'],[.08,.92,'#62bba4'],[.92,.92,'#d9b735']]) {
        g.fillStyle=color;g.fillRect(x*360-11,y*480-11,22,22);
      }
      window.testPhoto=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.95));
    });
    await openPhoto(page);
    const panel=page.locator('.book-photo-dialog[open]'), canvas=panel.locator('[data-outline] canvas');
    const source=await canvas.evaluate((c,pts)=>{
      const g=c.getContext('2d');
      return {w:c.width,h:c.height,pixels:pts.map(([x,y])=>Array.from(g.getImageData(Math.floor(x*c.width),Math.floor(y*c.height),1,1).data).slice(0,3))};
    },samplePoints);
    assert.deepEqual([source.w,source.h],[360,480]);
    const rect=await canvas.boundingBox(), body=await panel.locator('.book-photo-body').boundingBox();
    assert.ok(rect.width>120 && Math.abs(rect.width/rect.height-.75)<.01 && rect.y>=body.y-1 &&
      rect.y+rect.height<=body.y+body.height+1,'Full photo should fit inside the visible crop body');
    for(const label of ['Cancel','Use Full Photo','Use Crop']) {
      const r=await panel.getByRole('button',{name:label,exact:true}).boundingBox();
      assert.ok(r && r.x>=0 && r.x+r.width<=321 && r.y>=insets.top && r.y+r.height<=640-insets.bottom,
                label+' should be within the safe viewport');
    }
    const actual=await page.evaluate(async({png,rect,points})=>{
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const g=c.getContext('2d');g.drawImage(img,0,0);
      return points.map(([x,y])=>Array.from(g.getImageData(Math.round(rect.x+x*rect.width),Math.round(rect.y+y*rect.height),1,1).data).slice(0,3));
    },{png:(await page.screenshot({scale:'css'})).toString('base64'),rect,points:samplePoints});
    for(let i=0;i<5;i++) {
      const expected=source.pixels[i].map(v=>i===4?v:v*.8);
      assert.ok(closeRGB(actual[i],expected,5),name+' pixel '+i+' actual '+actual[i]+' expected '+expected);
    }
    const edge=panel.locator('[data-edge="Top"]');
    const midpoint=await edge.evaluate(el=>{
      const stage=el.ownerSVGElement.getBoundingClientRect();
      return {x:stage.left+stage.width*(el.x1.baseVal.value+el.x2.baseVal.value)/2,
              y:stage.top+stage.height*(el.y1.baseVal.value+el.y2.baseVal.value)/2};
    });
    const initialY=Number(await edge.getAttribute('y1'));
    await page.mouse.move(midpoint.x,midpoint.y);await page.mouse.down();
    await page.mouse.move(midpoint.x,midpoint.y+6,{steps:3});await page.mouse.up();
    assert.ok(Number(await edge.getAttribute('y1'))>initialY+.005,'Dragging the edge should move the suggested outline');
    const corner=panel.locator('.photo-corner').first();
    const original=await corner.evaluate(el=>el.style.left);
    await corner.focus();await page.keyboard.press('Shift+ArrowRight');
    assert.notEqual(await corner.evaluate(el=>el.style.left),original);
    await panel.getByRole('button',{name:'Use Crop',exact:true}).click();
    async function readOutput() {
      return page.evaluate(async()=>{
        const src=await window.photoResult;
        if(!src)return null;
        const im=new Image();im.src=src;await im.decode();
        const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;
        const g=c.getContext('2d');g.drawImage(im,0,0);
        return {width:c.width,height:c.height,topRight:Array.from(g.getImageData(Math.floor(.92*c.width),Math.floor(.08*c.height),1,1).data).slice(0,3)};
      });
    }
    const crop=await readOutput();
    assert.ok(crop.width>=190 && crop.width<=240 && crop.height>=290 && crop.height<=350,'Use Crop should return the outlined book');
    await openPhoto(page);
    await panel.getByRole('button',{name:'Rotate 90°',exact:true}).click();
    await panel.getByRole('button',{name:'Use Full Photo',exact:true}).click();
    const full=await readOutput();
    assert.deepEqual([full.width,full.height],[480,360]);
    assert.ok(closeRGB(full.topRight,source.pixels[0],8),'The full image retains its unshaded original corner after rotation');
    await openPhoto(page);
    await panel.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await readOutput(),null);
    assert.equal(await page.locator('#modal[open]').count(),1);
    assert.deepEqual(errors,[]);
    await checkBookPhotoPicker(browser);
    console.log('PASS '+name+': camera and gallery controls, picker and crop cancellation, HTTPS validation, full original, outside-only dim, safe-area actions, adjusted crop, rotation, full photo and cancel.');
  } finally { await browser.close(); }
}
(async()=>{await smoke(chromium,'Chromium');await smoke(webkit,'WebKit');})().catch(err=>{console.error(err);process.exitCode=1});
