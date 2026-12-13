'use strict';
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const script=fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0];
(async()=>{
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
   const page=await browser.newPage({viewport:{width:360,height:800}});
   page.setDefaultTimeout(5000);
   const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
   await page.route('**/*',r=>r.abort());
   await page.route('https://test.invalid/',r=>r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'')}));
   await page.goto('https://test.invalid/');
   await page.locator('#testingNotice').evaluate(el=>el.remove());
   for(const path of ['style.css','v122-intelligence.css'])await page.addStyleTag({path});
   await page.addScriptTag({content:script});await page.addScriptTag({path:'v122-intelligence.js'});
   await page.evaluate(()=>{
    cloudUser={uid:'tester'};auth={currentUser:cloudUser};cloudReady=true;
    webSubscriptionAccess={owner:'tester',plan:'annual',paidThroughMs:null,checkedAt:Date.now()};
    settings={...defaults(),theme:'Lavender',userProfile:{firstName:'Demo',lastName:'Reader',photo:''},homeRows:[]};
    books=Array.from({length:12},(_,i)=>({owned:true,format:'Paperback',id:'demo'+i,title:'Title '+i,author:'Author name long enough to truncate '+i,genre:'Genre '+i,genreManual:true,added:'2025-01-01'}));
    applyTheme();TTCCollectionIntelligence.panel();
    const rail=document.createElement('div');document.getElementById('app').prepend(rail);
    TTCCollectionIntelligence.mount(document.getElementById('collectionIntelligencePage'),rail);
    for(const n of [9,10,11]){
     const markup=rankedSection('test','Genres','Genres',books.slice(0,n).map(b=>[b.genre,1]));
     if((n>10)!==markup.includes('Show All')||(n>10)!==markup.includes('Top 10'))throw Error('Rank boundary '+n);
    }
   });
   await page.locator('[data-v122-picker]').selectOption('overview');
   const headers=page.locator('.v122-content[data-section=overview] h3.rank-heading');
   for(const width of [320,768,360]){
    await page.setViewportSize({width,height:800});
    const positions=await headers.evaluateAll(rows=>rows.map(row=>{
     const bounds=row.getBoundingClientRect(),style=getComputedStyle(row);
     const title=row.querySelector('span'),button=row.querySelector('button');
     return {offset:title.getBoundingClientRect().left-bounds.left-parseFloat(style.paddingLeft),
      align:getComputedStyle(title).textAlign,
      end:button?bounds.right-button.getBoundingClientRect().right-parseFloat(style.paddingRight):null};
    }));
    assert.equal(positions.length,5);
    assert.ok(positions.some(p=>p.end===null)&&positions.some(p=>p.end!==null));
    for(const p of positions){
     assert.ok(Math.abs(p.offset)<1&&p.align==='left','Left-aligned Insights title '+JSON.stringify(p));
     if(p.end!==null)assert.ok(Math.abs(p.end)<1,'Right-aligned Show All '+JSON.stringify(p));
    }
   }
   await page.locator('[data-rank=ins-authors]').click();
   const d=page.locator('.rank-all');
   assert.equal(await d.locator('.rank-name').count(),12);
   await d.locator('input').fill('TRUNCATE 11');
   const only=d.locator('.rank-name');
   assert.equal(await only.count(),1);
   assert.match(await only.innerText(),/\.{4}$/);
   await only.click();assert.match(await page.locator('.rank-full-name').innerText(),/truncate 11/);
   await page.mouse.click(12,12);assert.equal(await d.locator('input').inputValue(),'TRUNCATE 11');
   await d.locator('input').fill('missing');assert.match(await d.innerText(),/No Results Found!/);
   await d.getByText('Close',{exact:true}).click();await d.waitFor({state:'detached'});
   assert.equal(await page.locator('.rank-all').count(),0);
   await page.evaluate(()=>{
    connectionCall=async({action})=>({connections:action==='list'?[{id:'a'.repeat(64),recipientEmail:'reader@example.test',status:'accepted',direction:'outgoing',role:'viewer',collections:['owned']}]:[]});
    const app=document.getElementById('app');app.replaceChildren();connectedLibrariesPanel();
    app.firstElementChild._loadConnections();
   });
   const controls=page.locator('.permissions button');
   await controls.first().waitFor();assert.deepEqual(await controls.allTextContents(),['Edit','Access','Contribute','Borrowing']);
   for(const name of ['Edit','Access','Contribute','Borrowing']){
    await page.locator('.permissions').getByText(name,{exact:true}).click();
    const opts=page.locator('.sharing-options');const apply=opts.getByText('Apply',{exact:true});
    assert.ok(await apply.isDisabled());await opts.locator('input:not(:checked)').first().check();assert.ok(await apply.isEnabled());
    await opts.getByText('Close',{exact:true}).click();await opts.waitFor({state:'detached'});
   }
   await page.evaluate(()=>{
    document.getElementById('app').replaceChildren();
    profileAppearancePanel();
    if(editionAddress('javascript:alert(1)')||editionAddress('http://example.test/')||!editionAddress('https://example.test/book/2'))throw Error('Title link validation');
   });
   const editor=page.locator('[data-profile-editor]');
   assert.ok(!await editor.locator('[data-slider-section]').isVisible());
   assert.equal(await editor.locator('[data-save-status]').count(),0);
   const buttons=await editor.locator('.profile-actions > *').evaluateAll(els=>els.map(el=>[el.offsetWidth,el.offsetHeight]));
   assert.equal(buttons.length,3);assert.deepEqual(buttons,[buttons[0],buttons[0],buttons[0]]);
   assert.deepEqual(errors,[]);
   console.log('PASS',engine.name(),'Top 10, search, name bubble, sharing settings, photo actions and title link handling');
  }finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
