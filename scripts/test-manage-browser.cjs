const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const src = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const themes = new Function(src.match(/^const themes=.*$/m)[0]+';return themes')();
const extract = (start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const sections = ['Collection Health', 'Library Valuation','Collection Statistics', 'Appearance & Themes','Personalize Your Library', 'My Profile',
  'Users With Access To My Library', 'Back Up Your Library', 'Cloud Account', 'Feedback & Support', 'About The Thousandth Chapter', 'Admin Panel'];
const groups=[['Collection Health'],['Collection Statistics','Library Valuation'],['My Profile','Personalize Your Library','Appearance & Themes'],['Users With Access To My Library'],['Back Up Your Library'],['Cloud Account'],['Feedback & Support'],['About The Thousandth Chapter'],['Admin Panel']];

async function checkViewport(browser, platform) {
  const page = await browser.newPage({viewport: {width: 375, height: 550}});
  try {
    const native = platform !== 'web';
    const ios = platform === 'ios';
    const main = '<header><h1>The Thousandth Chapter</h1></header><main id="app"><h2>Manage</h2>' +
      sections.map((name, i) => '<section class="card"><h3>'+name+'</h3>' +
        (name==='Admin Panel'?'<select class="admin-picker"><option>App Access</option><option>TTC Catalog</option></select>':'')+
        '<p>Sample content</p>'.repeat(name === 'Feedback & Support' ? 1 : 100) + '</section>').join('') + '</main>';
    const shell = ios ? main.replace('<main id="app">','<div id="ios-scroll-shell"><main id="app">')+'</div>' : main;
    await page.setContent('<!doctype html><html class="'+(native ? 'native-app native-'+platform : '')+'"><body>'+
      shell+'<nav id="nav"><button>Manage</button></nav><dialog id="modal"></dialog></body></html>');
    const topInset = ios ? 26 : 0;
    await page.addStyleTag({content: css.replace(/env\(safe-area-inset-top,\s*0px\)/g, topInset+'px')});
    await page.addScriptTag({content: "const $=s=>document.querySelector(s), modal=$('#modal'), playDistribution=false;"+
      "let moreTab='health',healthScroll=false,historyCalls=0;function ttcRememberNavigation(){historyCalls++}function applyTheme(){};"+
      "document.querySelector('#app .card:last-child')._loadBeta=()=>{};"+
      extract('function initializePinnedHeader(){','function initializeIOSLayout(){')+';initializePinnedHeader();'+extract('function organizeMore(){', 'const auditPresent=')+';organizeMore();'});

    const rail=page.locator('.more-rail'),menu=rail.getByRole('button',{name:'Menu',exact:true});
    const list=rail.locator('.manage-menu-list');
    assert.equal(await list.isVisible(),false);
    assert.equal(await list.locator('button').first().textContent(),'Account & Updates');
    assert.equal(await rail.locator('h2').textContent(),'Manage > Collection Health');
    assert.deepEqual((await list.locator('button').allTextContents()).slice(-3),['Feedback & Support','About','Admin Panel']);
    // Clicking the title, card body, or bottom navigation dismisses the menu, without changing section.
    for(const target of [rail.locator('h2'),page.locator('.card:visible h3').first(),page.locator('#nav button')]){
      await menu.click();assert.equal(await list.isVisible(),true);assert.equal(await menu.getAttribute('aria-expanded'),'true');
      await target.click({position:{x:5,y:5}});assert.equal(await list.isVisible(),false);assert.equal(await menu.getAttribute('aria-expanded'),'false');
      assert.deepEqual(await page.locator('.card:visible h3').allTextContents(),['Collection Health']);
    }
    await menu.click();await list.evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(await list.isVisible(),true);
    await menu.click();assert.equal(await list.isVisible(),false);
    await menu.click();await menu.press('Escape');assert.equal(await list.isVisible(),false);
    for(const group of groups){
      const name=group[0];
      const key=({'Collection Health':'health','Collection Statistics':'statistics','My Profile':'profile','Users With Access To My Library':'sharing','Back Up Your Library':'backup','Cloud Account':'account','Feedback & Support':'feedback','About The Thousandth Chapter':'about','Admin Panel':'beta'})[name];
      // Use the real toggle handler without Playwright auto-scrolling the sticky button.
      // Check layout coordinates at a stable scroll offset, independently of pointer navigation tests above.
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const layout=()=>page.evaluate(ios=>{const scroller=ios?document.querySelector('#ios-scroll-shell'):document.scrollingElement;const card=document.querySelector('#app .card:not([hidden])');return {scroll:scroller.scrollTop,contentHeight:scroller.scrollHeight,cardY:card.getBoundingClientRect().y+scroller.scrollTop}},ios);
      const closedRail=await rail.boundingBox(),closedLayout=await layout();
      await menu.evaluate(el=>el.click());
      const openRail=await rail.boundingBox(),menuBox=await menu.boundingBox(),panel=await list.boundingBox(),openLayout=await layout();
      const geometry=await list.evaluate(el=>{
        const items=[...el.querySelectorAll('button')],style=getComputedStyle(el),rect=el.getBoundingClientRect();
        const details=items.map(item=>{const s=getComputedStyle(item),r=item.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(item);return {align:s.textAlign,border:s.borderTopWidth,radius:s.borderTopLeftRadius,font:parseFloat(s.fontSize),width:r.width,textWidth:range.getBoundingClientRect().width,height:r.height}});
        return {position:style.position,gap:style.rowGap,border:style.borderTopWidth,details,width:rect.width};
      });
      assert.ok(panel&&Math.abs(panel.x+panel.width-(menuBox.x+menuBox.width))<=2,platform+' right-aligned panel');
      assert.ok(panel.width<openRail.width-35,platform+' compact content-width menu');
      assert.ok(Math.abs(openRail.height-closedRail.height)<=1&&Math.abs(openLayout.cardY-closedLayout.cardY)<=1&&Math.abs(openLayout.contentHeight-closedLayout.contentHeight)<=1,platform+' overlay must not move content '+JSON.stringify({closedLayout,openLayout}));
      assert.equal(geometry.position,'absolute');assert.equal(geometry.gap,'0px');assert.equal(geometry.border,'1px');
      assert.ok(geometry.details.every(i=>i.align==='center'&&i.border==='0px'&&i.radius==='0px'&&i.font===13&&i.height>=32&&Math.abs(i.width-geometry.details[0].width)<=1));
      assert.ok(geometry.width<=Math.max(...geometry.details.map(i=>i.textWidth))+36,platform+' longest-label width');
      const selectedLabel=await list.locator('[data-more="'+key+'"]').textContent();
      await list.locator('[data-more="'+key+'"]').click();assert.equal(await list.isVisible(),false);assert.deepEqual(await page.locator('.card:visible h3').allTextContents(),group);
      assert.equal(await rail.locator('h2').textContent(),'Manage > '+selectedLabel);
      const titleBox=await rail.locator('h2').boundingBox(),toggleBox=await menu.boundingBox();assert.ok(titleBox.x+titleBox.width<=toggleBox.x,platform+' heading must not overlap menu');
      await page.evaluate(ios=>{(ios?document.querySelector('#ios-scroll-shell'):document.scrollingElement).scrollTop=900},ios);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const box=await rail.boundingBox(),header=await page.locator('body > header').boundingBox();assert.ok(box.y>=header.y+header.height-2&&box.y+box.height<=550,platform+' sticky menu beneath fixed app header');
      if(key==='beta'){
        const picker=page.locator('.admin-picker');
        for(const name of ['App Access','TTC Catalog']){
          await picker.evaluate((el,val)=>el.value=val,name);
          const b=await picker.boundingBox();
          assert.ok(Math.abs(b.y-box.y-box.height)<=2,JSON.stringify({b,box,platform}));
          await menu.evaluate(e=>e.click());
          assert.ok(await list.locator('button').first().evaluate(el=>{
            const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
          }),platform+' first item above the selector');
          await menu.evaluate(e=>e.click());
        }
      }
    }
    assert.equal(await page.evaluate(()=>historyCalls),groups.length-1,'Each changed Manage section records navigation history');await page.evaluate(()=>{document.querySelector('#app').innerHTML='<h2>Manage</h2>'});
    await page.addScriptTag({content:"const nativeUpdateVersion='fixture-version',esc=String;"+extract('function aboutPanel(){','function feedbackPanel(){')+';aboutPanel();organizeMore();'});
    await page.locator('.more-rail').getByRole('button',{name:'Menu',exact:true}).click();
    assert.equal(await page.locator('#moreTabList [data-more=beta]').count(),0,'About is available without admin rights');
    await page.locator('#moreTabList [data-more=about]').click();
    assert.equal(await page.locator('.more-rail h2').textContent(),'Manage > About');
    assert.match(await page.locator('.about-panel').innerText(),/1,000 books/);
    assert.match(await page.locator('.about-panel').innerText(),/represents a journey/);
    assert.match(await page.locator('.about-panel').innerText(),/Version fixture-version/);
    assert.equal(await page.locator('.about-footer a').getAttribute('href'),'https://thethousandthchapter.com');
    await page.evaluate(() => {
      document.querySelector('#app').innerHTML='<div id="providerLogin"></div><div id="accountMethods"></div>';
    });
    await page.addScriptTag({content: "const auth={currentUser:{uid:'reader',email:'reader@example.com',emailVerified:true,providerData:[{providerId:'password'},{providerId:'apple.com'}]}},sdk={};"+
      (native ? "window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>"+JSON.stringify(platform)+"};" : '') +
      extract('function createFeatureAvailabilityRuntime(', 'async function iosStartupDeadline(') +
      extract('function statusBadge(value)', '\nfunction ') +
      extract('function passwordFields(){', 'async function authActionScreen(') +
      extract('function providerFor(id)', 'function parseGoodreadsCSV(') +
      ";providerControls($('#providerLogin'),false);providerControls($('#accountMethods'),true);"});
    const login = page.locator('#providerLogin'), methods = page.locator('#accountMethods');
    await page.waitForFunction(()=>featureAvailabilityReady());
    assert.equal(await login.getByRole('button',{name:/Continue With Facebook/}).count(),0,'Facebook defaults off and is not advertised');
    assert.equal(await methods.locator('.linked-method-row').filter({hasText:'Facebook'}).count(),0,'A disabled method leaves no account row or gap');
    await page.evaluate(()=>acceptFeatureAvailability({flags:{emailPassword:true,google:true,apple:true,facebook:true,replacementLookup:false},revision:1}));
    for (const name of ['Apple','Facebook']) {
      assert.ok(await login.getByRole('button',{name:'Continue With '+name, exact:true}).isEnabled());
      assert.ok(!(await methods.locator('.linked-method-row').filter({hasText:name}).innerText()).includes('Unavailable'));
    }
    const row = name => methods.locator('.linked-method-row').filter({hasText:name});
    assert.ok(await row('Facebook').getByRole('button',{name:'Connect'}).isEnabled());
    assert.ok(await row('Apple').getByRole('button',{name:'Disconnect'}).isEnabled());
    assert.ok(await row('Email').getByRole('button',{name:'Disconnect'}).isEnabled());
    assert.ok(await row('Google').getByRole('button',{name:'Connect'}).isEnabled());
    assert.ok(await login.getByRole('button',{name:'Continue With Google'}).isEnabled());
    await page.evaluate(()=>{
      auth.currentUser.providerData=[{providerId:'password'},{providerId:'google.com'}];
      acceptFeatureAvailability({flags:{emailPassword:true,google:false,apple:true,facebook:false,replacementLookup:false},revision:2});
    });
    assert.ok(await row('Email').getByRole('button',{name:'Disconnect'}).isDisabled(),'Disabled Google cannot be the only remaining login');
    assert.equal(await row('Google').count(),0,'An admin-disabled linked method is hidden');
    assert.equal(await login.getByRole('button',{name:/Continue With Google/}).count(),0);
    assert.deepEqual(await page.evaluate(()=>auth.currentUser.providerData.map(p=>p.providerId)),['password','google.com'],'Hiding a method preserves the linked credential records');
    assert.equal(await page.evaluate(()=>auth.currentUser.uid),'reader','Availability changes preserve the current session');
    await page.evaluate(()=>acceptFeatureAvailability({flags:{emailPassword:true,google:true,apple:true,facebook:true,replacementLookup:false},revision:3}));
    await page.evaluate(() => {
      auth.currentUser.providerData=[{providerId:'password'}];
      providerControls(document.querySelector('#accountMethods'),true);
    });
    assert.ok(await row('Email').getByRole('button',{name:'Disconnect'}).isDisabled(),'Keep the only remaining sign-in method');
    for (const name of ['Apple','Facebook','Google']) assert.ok(await row(name).getByRole('button',{name:'Connect'}).isEnabled());
    await page.evaluate(()=>acceptFeatureAvailability({flags:{emailPassword:true,google:true,apple:true,facebook:false,replacementLookup:false},revision:4}));
    const face = button => button.evaluate(el=>({fill:getComputedStyle(el).backgroundColor,opacity:Number(getComputedStyle(el).opacity)}));
    const green = 'rgb(33, 122, 61)', red = 'rgb(165, 44, 54)';
    const assertMuted = async (button, label) => {
      assert.ok(await button.isDisabled(),label+' is unavailable');
      const style=await face(button);
      assert.ok(style.opacity<1&&![green,red].includes(style.fill),label+' stays muted');
    };
    for(const name of ['Lavender','Midnight']){
      await page.evaluate(colors=>{
        ['--green','--gold','--paper','--ink','--card','--headerInk'].forEach((key,i)=>document.documentElement.style.setProperty(key,colors[i]));
        auth.currentUser.providerData=[{providerId:'password'},{providerId:'apple.com'}];
        providerControls(document.querySelector('#accountMethods'),true,false);
      },themes[name]);
      const disconnect=row('Apple').getByRole('button',{name:'Disconnect',exact:true});
      const connect=row('Google').getByRole('button',{name:'Connect',exact:true});
      assert.ok(await disconnect.isEnabled());assert.equal((await face(disconnect)).fill,red,name+' available Disconnect is red');
      assert.ok(await connect.isEnabled());assert.equal((await face(connect)).fill,green,name+' available Connect is green');
      assert.equal(await row('Facebook').count(),0,name+' admin-disabled provider stays absent');
      await page.evaluate(()=>{unlinkBusy=true;providerControls(document.querySelector('#accountMethods'),true,false)});
      await assertMuted(row('Google').getByRole('button',{name:'Connect',exact:true}),name+' busy enabled provider Connect');
      await page.evaluate(()=>{unlinkBusy=false;providerControls(document.querySelector('#accountMethods'),true,false)});
      await disconnect.click();
      const confirmation=methods.locator('.unlink-confirm');
      assert.equal((await face(confirmation.getByRole('button',{name:'Verify & Disconnect',exact:true}))).fill,red,name+' disconnect confirmation is red');
      await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.evaluate(()=>{
        auth.currentUser.providerData=[{providerId:'google.com'}];
        providerControls(document.querySelector('#accountMethods'),true,false);
      });
      await assertMuted(row('Google').getByRole('button',{name:'Disconnect',exact:true}),name+' only remaining method Disconnect');
      await row('Email').getByRole('button',{name:'Connect',exact:true}).click();
      const passwordForm=confirmation.locator('form');
      await passwordForm.waitFor({state:'visible'});
      const passwordConnect=passwordForm.getByRole('button',{name:'Connect',exact:true});
      await assertMuted(passwordConnect,name+' incomplete password Connect');
      await passwordForm.locator('[name=newPassword]').fill('Library-Color-123');
      await passwordForm.locator('[name=confirmPassword]').fill('Library-Color-123');
      assert.ok(await passwordConnect.isEnabled());assert.equal((await face(passwordConnect)).fill,green,name+' valid password Connect is green');
      await passwordForm.locator('[name=confirmPassword]').fill('Different-Password-123');
      await assertMuted(passwordConnect,name+' mismatched password Connect');
      await passwordForm.getByRole('button',{name:'Cancel',exact:true}).click();
    }
    // The real login and registration markup must collapse email controls without hiding enabled OAuth methods.
    await page.evaluate(()=>{
      auth.currentUser=null;
      document.querySelector('header').append(document.createElement('small'));
      window.applyRememberedTheme=()=>{};window.readRegistration=async()=> 'open';window.invitationEmail=()=>'';
      acceptFeatureAvailability({flags:{emailPassword:false,google:true,apple:true,facebook:false,replacementLookup:false},revision:5});
    });
    await page.addScriptTag({content:'let cloudReady=false;'+extract('function registrationControls(){','function profilePhotoValid(')+extract("function loginScreen(message='')",'function cloudPanel()')+';loginScreen();'});
    const emailForm=page.locator('#loginForm'),registration=page.locator('#app > section.card');
    assert.equal(await emailForm.isVisible(),false);assert.equal(await emailForm.evaluate(el=>getComputedStyle(el).display),'none');assert.equal(await emailForm.boundingBox(),null);
    assert.equal(await page.locator('#resetPassword').isVisible(),false,'Password reset entry hides with disabled email login');
    assert.equal(await registration.isVisible(),false);assert.equal(await registration.evaluate(el=>getComputedStyle(el).display),'none');assert.equal(await registration.boundingBox(),null);
    assert.ok(await page.getByRole('button',{name:'Continue With Google',exact:true}).isVisible());
    assert.ok(await page.getByRole('button',{name:'Continue With Apple',exact:true}).isVisible());
    assert.equal(await page.getByRole('button',{name:/Continue With Facebook/}).count(),0);
    await page.evaluate(()=>acceptFeatureAvailability({flags:{emailPassword:true,google:false,apple:false,facebook:false,replacementLookup:false},revision:6}));
    assert.ok(await emailForm.isVisible());assert.ok(await registration.isVisible());assert.ok(await page.locator('#resetPassword').isVisible());
    assert.equal(await page.locator('#providerLogin').isVisible(),false);assert.equal(await page.locator('#providerLogin').evaluate(el=>getComputedStyle(el).display),'none');assert.equal(await page.locator('#providerLogin').boundingBox(),null);
    await page.evaluate(()=>acceptFeatureAvailability({flags:{emailPassword:true,google:true,apple:true,facebook:true,replacementLookup:false},revision:7}));
    for(const name of ['Google','Apple','Facebook'])assert.ok(await page.getByRole('button',{name:'Continue With '+name,exact:true}).isVisible());
    console.log('PASS '+browser.browserType().name()+' '+platform+': pinned Manage controls, compact menu, hidden admin-disabled sign-in methods and green/red/muted available linked actions');
  } finally { await page.close(); }
}

(async () => {
  for (const [engine, platforms] of [[chromium, ['web','android']], [webkit, ['web','ios']]]) {
    const browser = await engine.launch();
    try { for (const platform of platforms) await checkViewport(browser, platform); }
    finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode=1; });
