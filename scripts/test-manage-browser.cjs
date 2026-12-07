const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const src = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const extract = (start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const sections = ['Collection Health', 'Library Valuation','Collection Statistics', 'Appearance & Themes','Personalize Your Library', 'My Profile',
  'Connected Libraries', 'Back Up Your Library', 'Cloud Account', 'Feedback & Support', 'Admin Panel'];
const groups=[['Collection Health'],['Collection Statistics','Library Valuation'],['My Profile','Personalize Your Library','Appearance & Themes'],['Connected Libraries'],['Back Up Your Library'],['Cloud Account'],['Feedback & Support'],['Admin Panel']];

async function checkViewport(browser, platform) {
  const page = await browser.newPage({viewport: {width: 375, height: 550}});
  try {
    const native = platform !== 'web';
    const ios = platform === 'ios';
    const main = '<header><h1>The Thousandth Chapter</h1></header><main id="app"><h2>Library Tools</h2>' +
      sections.map((name, i) => '<section class="card"><h3>'+name+'</h3>' +
        '<p>Sample content</p>'.repeat(name === 'Feedback & Support' ? 1 : 100) + '</section>').join('') + '</main>';
    const shell = ios ? '<div id="ios-scroll-shell">'+main+'</div>' : main;
    await page.setContent('<!doctype html><html class="'+(native ? 'native-app native-'+platform : '')+'"><body>'+
      shell+'<nav id="nav"><button>Manage</button></nav><dialog id="modal"></dialog></body></html>');
    const topInset = ios ? 26 : 0;
    await page.addStyleTag({content: css.replace(/env\(safe-area-inset-top,\s*0px\)/g, topInset+'px')});
    await page.addScriptTag({content: "const $=s=>document.querySelector(s), modal=$('#modal'), playDistribution=false;"+
      "let moreTab='health',healthScroll=false;function applyTheme(){};"+
      "document.querySelector('#app .card:last-child')._loadBeta=()=>{};"+
      extract('function organizeMore(){', 'const auditPresent=')+';organizeMore();'});

    const rail = page.locator('.more-rail'), slider = rail.getByRole('scrollbar');
    const tabs = rail.getByRole('tab');
    assert.equal(await tabs.count(), groups.length);
    for (let i=0; i<groups.length; i++) {
      await tabs.nth(i).click();
      assert.deepEqual(await page.locator('.card:visible h3').allTextContents(), groups[i]);
      await page.evaluate(ios => {
        (ios ? document.querySelector('#ios-scroll-shell') : document.scrollingElement).scrollTop=900;
      }, ios);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const box = await rail.boundingBox(), title = await rail.getByRole('heading').boundingBox();
      const track = await slider.boundingBox();
      assert.ok(box.y >= topInset-1 && title.y >= topInset-1 && track.y+track.height <= 550, platform+' sticky controls');
      if (i!==6) assert.ok(Math.abs(box.y-topInset)<=1, platform+' sticky top on '+groups[i][0]);
      assert.ok(track.width > 0 && track.height >= 18);
    }
    await slider.focus();
    await page.keyboard.press('Home');
    assert.equal(await slider.getAttribute('aria-valuenow'), '0');
    await page.keyboard.press('End');
    assert.equal(await slider.getAttribute('aria-valuenow'), '100');

    await page.evaluate(() => {
      document.querySelector('#app').innerHTML='<div id="providerLogin"></div><div id="accountMethods"></div>';
    });
    await page.addScriptTag({content: "const auth={currentUser:{providerData:[{providerId:'password'},{providerId:'apple.com'}]}},sdk={};"+
      (native ? "window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>"+JSON.stringify(platform)+"};" : '') +
      extract('function statusBadge(value)', '\nfunction ') +
      extract('function providerFor(id)', 'function parseGoodreadsCSV(') +
      ";providerControls($('#providerLogin'),false);providerControls($('#accountMethods'),true);"});
    const login = page.locator('#providerLogin'), methods = page.locator('#accountMethods');
    for (const name of ['Apple','Facebook']) {
      assert.ok(await login.getByRole('button',{name:'Continue with '+name+' · Unavailable', exact:true}).isDisabled());
      assert.ok((await methods.locator('.linked-method-row').filter({hasText:name}).innerText()).includes('Unavailable'));
    }
    const row = name => methods.locator('.linked-method-row').filter({hasText:name});
    assert.ok(await row('Facebook').getByRole('button',{name:'Connect'}).isDisabled());
    assert.ok(await row('Apple').getByRole('button',{name:'Disconnect'}).isEnabled());
    assert.ok(await row('Email').getByRole('button',{name:'Disconnect'}).isDisabled());
    assert.ok(await row('Google').getByRole('button',{name:'Connect'}).isEnabled());
    assert.ok(await login.getByRole('button',{name:'Continue with Google'}).isEnabled());
    console.log('PASS '+browser.browserType().name()+' '+platform+': pinned Manage controls, scrollable tabs and provider availability');
  } finally { await page.close(); }
}

(async () => {
  for (const [engine, platforms] of [[chromium, ['web','android']], [webkit, ['web','ios']]]) {
    const browser = await engine.launch();
    try { for (const platform of platforms) await checkViewport(browser, platform); }
    finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode=1; });
