const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');

const origin = 'http://library.test';
const noticeKey = 'ttc-testing-notice';
const staticFiles = new Set(['/index.html', '/app.js', '/style.css', '/test-config.js', '/icon-192.png', '/manifest.json']);

async function assertInlineLoading(page) {
  const status = page.locator('#app [role="status"]');
  await status.waitFor();
  assert.ok((await status.innerText()).trim(), 'The loading status needs readable text');
  assert.equal(await page.locator('#app img, .startup-splash').count(), 0);
  const position = await status.evaluate(el => getComputedStyle(el).position);
  assert.ok(!['absolute', 'fixed'].includes(position), 'The loading status should stay in the app layout');
}

async function verifyNotice(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 360 }, isMobile: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let policyChecks = 0;
    let updateAvailable = false;
    let startScript;
    const delayedScript = new Promise(resolve => { startScript = resolve; });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/update-policy.json') {
        policyChecks++;
        return route.fulfill({ path: 'update-policy.json' });
      }
      if (url.origin === origin && url.pathname === '/sw.js' && url.searchParams.has('check')) {
        const version = updateAvailable ? '999.0.0' : '0.0.0';
        return route.fulfill({ body: "const CACHE='thousandth-chapter-v" + version + "';" });
      }
      if (url.origin === origin && staticFiles.has(url.pathname)) {
        if (url.pathname === '/app.js') await delayedScript;
        return route.fulfill({ path: url.pathname.slice(1) });
      }
      return route.abort();
    });
    // Hold authentication and a returning user's access check independently.
    await page.addInitScript(() => {
      window.authStarts = 0;
      window.TTCFirebaseModules = {
        app: { initializeApp() { window.authStarts++; return {}; }, getApp: () => ({}) },
        functions: {
          getFunctions: () => ({}),
          httpsCallable: (_, name) => async () => {
            if (name === 'getSubscriptionAccess') {
              window.planChecks = (window.planChecks || 0) + 1;
              return {data:{canUseWeb:true, paidThroughMs:null}};
            }
            if (name === 'betaAdministration') return {data:{}};
            throw Error('Unexpected callable '+name);
          }
        },
        auth: { getAuth: () => ({}), setPersistence: async () => {}, onAuthStateChanged: (auth, notify) => { window.notifyAuth = user => { auth.currentUser = user; return notify(user); }; } },
        firestore: {
          getFirestore: () => ({}),
          doc: (_, ...parts) => parts.join('/'),
          getDocFromServer: async path => {
            if (path === 'approvedUsers/returning') {
              return new Promise((_, reject) => { window.failAccessCheck = () => reject(Error('Test access failure')); });
            }
            return { data: () => ({ mode: 'invite' }) };
          }
        }
      };
    });
    const heading = page.getByRole('heading', { name: 'A note for our testers', exact: true });
    const notice = page.getByRole('dialog', { name: 'A note for our testers' });
    const acknowledge = page.getByRole('button', { name: 'I understand', exact: true });
    const signIn = page.locator('#loginForm');
    const update = page.getByRole('dialog', { name: 'Update Required' });

    await page.goto(origin + '/index.html', { waitUntil: 'commit' });
    await page.locator('#testingNotice[open]').waitFor();
    assert.equal(await acknowledge.isDisabled(), true);
    assert.notEqual(await acknowledge.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(33, 122, 61)','Unavailable acknowledgment stays muted');
    assert.equal(await page.locator('.startup-status').count(),0);
    startScript();
    await heading.waitFor();
    const copy = await notice.innerText();
    assert.match(copy, /early testing/i);
    assert.match(copy, /Manage[\s\S]*Feedback & Support/);
    assert.match(copy, /required updates|updates.{0,20}required/i);
    await page.keyboard.press('Escape');
    assert.equal(await notice.isVisible(), true);
    await page.reload();
    await heading.waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), noticeKey), null);
    assert.equal(await signIn.count(), 0);
    assert.equal(await page.evaluate(() => window.authStarts), 0);
    assert.equal(policyChecks, 0);

    const bounds = await acknowledge.boundingBox();
    assert.equal(await acknowledge.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(33, 122, 61)','Enabled acknowledgment follows the app-wide green policy');
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 321 &&
      bounds.y >= -1 && bounds.y + bounds.height <= 361, 'Button must fit on a short phone screen');
    await acknowledge.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => typeof window.notifyAuth === 'function');
    const opening = notice.getByRole('button', { name: 'Opening…' });
    assert.equal(await opening.isDisabled(), true);
    assert.notEqual(await opening.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(33, 122, 61)','Busy acknowledgment returns to muted styling');
    assert.equal(await notice.isVisible(), true);
    assert.equal(await notice.locator('img[src="icon-192.png"]').count(), 1);
    assert.equal(await page.locator('#app img:not(#testingNotice img)').count(), 0);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), noticeKey), null);
    assert.equal(await page.evaluate(() => window.authStarts), 1);
    assert.ok(policyChecks > 0);
    await page.evaluate(() => window.notifyAuth(null));
    await signIn.waitFor();
    await notice.waitFor({ state: 'detached' });

    // A focus/visibility change while the runtime remains alive is not a new launch.
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await notice.count(), 0);
    // Legacy stored acknowledgments must not suppress cold-launch notices.
    await page.evaluate(key => localStorage.setItem(key, '1'), noticeKey);
    await page.reload();
    await heading.waitFor();
    assert.equal(await page.evaluate(() => window.authStarts), 0);
    await acknowledge.click();
    await page.waitForFunction(() => typeof window.notifyAuth === 'function');
    await page.evaluate(() => { window.notifyAuth({ uid: 'returning', emailVerified: true }); });
    await page.waitForFunction(() => typeof window.failAccessCheck === 'function');
    assert.equal(await page.evaluate(() => window.planChecks), 1, 'Verify Premium before reading the cloud library');
    assert.equal(await notice.isVisible(), true);
    assert.equal(await notice.getByRole('button', {name:'Opening…'}).isDisabled(),true);
    await page.evaluate(() => window.failAccessCheck());
    await page.getByRole('button', { name: 'Retry' }).waitFor();

    updateAvailable = true;
    await page.evaluate(key => localStorage.setItem(key, '0'), noticeKey);
    const checksBeforeReload = policyChecks;
    await page.reload();
    await heading.waitFor();
    assert.equal(await signIn.count(), 0);
    assert.equal(policyChecks, checksBeforeReload);
    await acknowledge.click();
    await update.waitFor();
    await notice.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    assert.equal(await update.isVisible(), true);
    updateAvailable = false;
    await update.getByRole('button', { name: 'Update Now' }).click();
    await page.waitForURL(url => url.searchParams.has('update'));
    await heading.waitFor();
    await acknowledge.click();
    await page.waitForFunction(() => typeof window.notifyAuth === 'function');
    await page.evaluate(() => window.notifyAuth(null));
    await signIn.waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), noticeKey), '0');
    assert.deepEqual(errors, []);
    console.log('PASS ' + engine.name() + ': cold launches, background resume, slow session restoration and required updates');
  } finally {
    await browser.close();
  }
}

(async () => {
  await verifyNotice(chromium);
  await verifyNotice(webkit);
})().catch(error => { console.error(error); process.exitCode = 1; });
