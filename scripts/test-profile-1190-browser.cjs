const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
function extract(a,b){const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i,a);return src.slice(i,j)}
const code=extract('const bookLanguages=','function profileComplete(')+extract('function sharedGoalWidth(','function home(){')+extract('const defaultHomeTiles=','function homeTileCount(')+extract('function readableThemeForeground(','function applyTheme(')+extract('function profileAppearanceValues(','function goalPreferencesPanel(');
function fixture(){
 const $=s=>document.querySelector(s),clone=x=>JSON.parse(JSON.stringify(x)),esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const themes={Classic:['#183b28','#b58b43','#f3ead6','#183526','#f8efd9','#fff0d0'],Lavender:['#69528e','#b17caa','#f7efff','#36274c','#fffaff','#ffffff']};
 const books=[],fitSliderCaptions=()=>{};
 const defaults=()=>({libraryName:'My Library',goals:{2026:50}});
 const cloudUser={uid:'owner'},auth={currentUser:cloudUser},cloudBusy=false,offlineSyncOwner=null,pendingAdds=[],offlineCached=false;
 let settings={...defaults(),theme:'Lavender',userProfile:{firstName:'Sample',lastName:'Reader',photo:''}},writes=0,failSave=false,left=false;
 const profilePrefill=(u,p)=>clone(p),profileComplete=p=>!!(p.firstName&&p.lastName),profilePhotoValid=()=>true,profileAvatar=()=>document.createElement('span');
 const equalCanonical=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sharedId='a'.repeat(64);
 function sharedRowScope(kind){return ({recent:'recent',finished:'readHistory',reading:'readingStatus',tbr:'tbr',wishlist:'wishlist'})[kind]}
 const connectionCall=async()=>({connections:[{id:sharedId,libraryName:'Shared Example',direction:'incoming',status:'accepted',collections:['recent','wishlist']}]});
 function applyTheme(p=settings){['--green','--gold','--paper','--ink','--card','--headerInk'].forEach((key,i)=>document.documentElement.style.setProperty(key,(themes[p.theme]||themes.Classic)[i]));}
 function toast(message,kind=''){const t=$('#toast');t.textContent=message;t.className=kind;t.style.display='block'}
 function orgShell(title,body){const d=$('#modal');if(d.open)d.close();d.innerHTML='<div class="row spread"><h2>'+esc(title)+'</h2><button>Close</button></div>'+body;d.showModal();return d}
 function closeModal(){ $('#modal').close() }
 async function cloudSave(){if(failSave)throw Error('Test Failure');writes++}
 function go(){left=true}
}
async function check(browser,platform){
 const page=await browser.newPage({viewport:{width:390,height:720}});
 try{
 const native=platform!=='web';
 await page.setContent('<!doctype html><html class="'+(native?'native-app native-'+platform:'')+'"><body><div id="'+(platform==='android'?'android-scroll-shell':platform==='ios'?'ios-scroll-shell':'test-shell')+'"><header><h1>The Thousandth Chapter</h1><small></small></header><main id="app"><div class="card"><form id="nameForm"></form></div></main></div><nav id="nav"><button>Manage</button></nav><dialog id="modal"></dialog><div id="toast"></div></body></html>');
 await page.addStyleTag({content:css});
 const mock=fixture.toString();
 await page.addScriptTag({content:mock.slice(mock.indexOf('{')+1,mock.lastIndexOf('}'))+'\n'+code+'\napplyTheme();profileAppearancePanel();'});
 const editor=page.locator('[data-profile-editor]'),save=editor.getByRole('button',{name:'Save',exact:true}),notice=page.locator('#toast'),dialog=page.locator('#modal');
 await editor.waitFor();
 assert.doesNotMatch(await editor.textContent(),/TTC Catalog|help build the shared catalog/i);
 assert.deepEqual((await editor.locator('.profile-edit-section > h4').allTextContents()).slice(0,2),['Profile','Appearance']);
 const language=editor.locator('[data-recommendation-language]');
 assert.equal(await language.inputValue(),'en');
 assert(await language.evaluate(select=>select.required));
 await language.selectOption('es');assert(await save.isEnabled());
 await language.selectOption('en');
 assert(await save.isDisabled());
 await editor.getByRole('checkbox',{name:'Physical Book Collection Goal'}).uncheck();
 assert(await save.isEnabled());
 await editor.getByRole('checkbox',{name:'Physical Book Collection Goal'}).check();
 assert(await save.isDisabled());
 const picker=editor.locator('.profile-home-dropdown');
 const check=name=>editor.getByRole('checkbox',{name,exact:true});
 const rec=check('Recommendations'),tiles=check('Tiles'),sliders=check('Sliders');
 assert.deepEqual(await editor.locator('.customize-home label.check').allTextContents().then(a=>a.map(x=>x.trim())),['Recommendations','Physical Book Collection Goal','Annual Reading Challenge','Reading Streak','Tiles','Sliders']);
 assert(await rec.isChecked()&&await tiles.isChecked()&&await sliders.isChecked());
 for(const [control,kind] of [[tiles,'tiles'],[sliders,'rows']]){
  const button=editor.locator('[data-'+kind+']');
  const [a,b]=await Promise.all([control.boundingBox(),button.boundingBox()]);
  assert(b.x>a.x&&Math.abs(a.y+a.height/2-b.y-b.height/2)<2);
  await control.uncheck();assert(!await button.isVisible());assert(await rec.isChecked());
  await control.check();assert(await button.isVisible());
 }
 assert(await save.isDisabled());
 for(const width of [320,360,390,430,768]){
  await page.setViewportSize({width,height:720});
  const [last,select,logBox]=await Promise.all(['[data-last]','[data-recommendation-language]','[data-track-reading-log]'].map(sel=>editor.locator(sel).boundingBox()));
  assert(Math.abs(last.x-select.x)<1&&Math.abs(last.width-select.width)<1&&last.y+last.height<=select.y);
  assert(logBox.x<select.x&&logBox.y<select.y+select.height&&logBox.y+logBox.height>select.y);
  // Wait for responsive fonts and ResizeObserver, then measure a single frame.
  const {a,b,c,track,labels,pitch,overflow}=await editor.locator('.customize-home').evaluate(async root=>{
   await document.fonts.ready;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
   const rect=selector=>root.querySelector(selector).getBoundingClientRect().toJSON();
   const labels=Array.from(root.querySelectorAll('.home-goal-options span'),el=>{
    const text=document.createRange();text.selectNodeContents(el);
    const boxes=Array.from(text.getClientRects()).filter(r=>r.width>0);
    return {lines:new Set(boxes.map(r=>Math.round(r.y))).size,right:text.getBoundingClientRect().right}
   });
   return {a:rect('[data-physical]'),b:rect('[data-reading]'),c:rect('.goal-size'),track:rect('[data-goals-width]'),
           labels,pitch:rect(':scope > label.check').height,overflow:root.scrollWidth-root.clientWidth};
  });
  assert(c.x>a.x&&c.x+c.width<=width&&Math.abs((a.y+a.height/2+b.y+b.height/2)/2-(c.y+c.height/2))<2);
  assert(overflow<=1);
  assert(labels.every(label=>label.lines===1&&label.right+3<=c.x),'Both goal labels must fit beside the selector at '+width+' '+JSON.stringify({labels,c}));
  assert(Math.abs(b.y-a.y-pitch)<1,'The two goal rows keep normal checkbox spacing');
  assert(Math.abs(track.y+track.height/2-(a.y+a.height/2+b.y+b.height/2)/2)<1,'Width slider is centered between both checkboxes');
 }
 await page.setViewportSize({width:390,height:720});
 await editor.getByRole('button',{name:/Home Page Tiles/}).click();
 await picker.getByRole('button',{name:'Apply',exact:true}).click();
 assert(await save.isDisabled());
 assert.match(await notice.innerText(),/No Changes To Apply/);
 await editor.getByRole('button',{name:/Home Page Tiles/}).click();
 assert.equal(await picker.getByRole('checkbox').count(),20);
 await picker.getByRole('checkbox',{name:'Virtual Bookshelf',exact:true}).check();
 await picker.getByRole('button',{name:'Apply',exact:true}).click();
 assert(await save.isEnabled());
 assert.match(await notice.innerText(),/Save To Keep Changes/);
 {
  const widthControl=editor.locator('[data-goals-width]');
  assert.equal(await editor.locator('.goal-size input').count(),1);
  assert.equal(await widthControl.inputValue(),'100');
  await widthControl.press('ArrowLeft');assert.equal(await widthControl.inputValue(),'50');
 }
 await editor.getByRole('checkbox',{name:'Reading Streak',exact:true}).check();
 assert.equal(await notice.evaluate(el=>getComputedStyle(el).pointerEvents),'none','Notifications must not intercept clicks');
 await editor.getByRole('button',{name:/Home Page Book Sliders/}).click();
 assert.equal(await picker.getByRole('checkbox').count(),11);
 assert.equal(await picker.getByRole('checkbox',{name:/Recommended/}).count(),0);
 await picker.getByRole('checkbox',{name:'Wishlist',exact:true}).check();
 await picker.locator('select').selectOption('a'.repeat(64));
 assert.equal(await picker.getByRole('checkbox').count(),2);
 await picker.getByRole('checkbox',{name:'Recently Added',exact:true}).check();
 await picker.locator('select').selectOption('own');
 assert(await picker.getByRole('checkbox',{name:'Wishlist',exact:true}).isChecked());
 await picker.getByRole('button',{name:'Apply',exact:true}).click();
 assert(await save.isEnabled());
 assert.equal(await page.evaluate(()=>settings.homeRows),undefined);
 await editor.getByRole('button',{name:/Home Page Book Sliders/}).click();
 await picker.getByRole('checkbox',{name:'Wishlist',exact:true}).uncheck();
 await picker.getByRole('button',{name:'Cancel',exact:true}).click();
 await language.selectOption('es');
 await page.evaluate(()=>{failSave=true});
 await save.click();
 assert(await save.isEnabled());
 assert.match(await notice.innerText(),/Unable To Save/);
 assert.equal(await page.evaluate(()=>writes),0);
 assert.equal(await page.evaluate(()=>preferredBookLanguage(settings)),'en');
 assert.equal(await language.inputValue(),'es');
 await page.evaluate(()=>{failSave=false});
 await save.click();
 await page.waitForFunction(()=>document.querySelector('[data-save]').disabled);
 assert.match(await notice.innerText(),/Changes Saved Successfully/);
 assert.equal(await page.evaluate(()=>writes),1);
 assert.equal(await page.evaluate(()=>settings.recommendationLanguage),'es');
 assert.equal(await page.evaluate(()=>settings.homeRows.length),4);
 assert.deepEqual(await page.evaluate(()=>[settings.physicalGoalWidth,settings.readingGoalWidth,settings.showReadingStreak]),[50,50,true]);
 assert.equal(await page.evaluate(()=>settings.goals[2026]),50);
 assert.equal(await page.evaluate(()=>settings.homeTiles.includes('shelves')),true);
 await tiles.uncheck();await sliders.uncheck();assert(!await editor.locator('[data-slider-section]').isVisible());
 await save.click();
 assert.deepEqual(await page.evaluate(()=>[homeTileSelection(settings),homeRowSelection(settings).map(x=>x.kind)]),[[],['recommended']]);
 await page.evaluate(()=>{document.querySelector('[data-profile-editor]').remove();profileAppearancePanel()});
 assert(!await tiles.isChecked()&&!await sliders.isChecked()&&await rec.isChecked());
 assert.equal(await language.inputValue(),'es');
 await rec.uncheck();await tiles.check();await sliders.check();await save.click();
 assert.deepEqual(await page.evaluate(()=>[homeTileSelection(settings).includes('shelves'),homeRowSelection(settings).map(x=>x.kind)]),[true,['recent','wishlist','recent']]);
 await rec.check();await save.click();
 assert.equal(await page.evaluate(()=>homeRowSelection(settings).filter(x=>x.kind==='recommended').length),1);
 assert.equal(await page.evaluate(()=>readableThemeForeground('#ffffff','#ffffff')),'#000000');
 assert.equal(await page.evaluate(()=>readableThemeForeground('#000000','#000000')),'#ffffff');
 await editor.getByRole('checkbox',{name:'Annual Reading Challenge'}).uncheck();
 await editor.getByRole('button',{name:'Close',exact:true}).click();
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 assert(await save.isEnabled());
 await editor.getByRole('button',{name:'Close',exact:true}).click();
 await dialog.getByRole('button',{name:'Discard Changes',exact:true}).click();
 assert.equal(await page.evaluate(()=>left),true);
 assert(await save.isDisabled());
 console.log('PASS '+browser.browserType().name()+' '+platform+': staged Profile & Appearance edits, independent goal toggles, popup apply/cancel, multi-library rows, save failure and recovery, contrast, close confirmation');
 }finally{await page.close()}
}
(async()=>{for(const [engine,platforms] of [[chromium,['web','android']],[webkit,['web','ios']]]){const b=await engine.launch();try{for(const p of platforms)await check(b,p)}finally{await b.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
