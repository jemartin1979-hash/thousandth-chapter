const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');

const origin = 'http://library.test';
const noticeKey = 'ttc-testing-notice';
const staticFiles = new Set(['/index.html', '/app.js', '/style.css', '/test-config.js', '/icon-192.png', '/manifest.json']);

async function verifyNotice(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 360 }, isMobile: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let policyChecks = 0;
    let updateAvailable = true;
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
        return route.fulfill({ path: url.pathname.slice(1) });
      }
      return route.abort();
    });
    // Use the real startup code with an offline signed-out Firebase adapter.
    await page.addInitScript(() => {
      window.authStarts = 0;
      window.TTCFirebaseModules = {
        app: { initializeApp() { window.authStarts++; return {}; } },
        auth: { getAuth: () => ({}), setPersistence: async () => {}, onAuthStateChanged: (_, notify) => notify(null) },
        firestore: { getFirestore: () => ({}) }
      };
    });
    const heading = page.getByRole('heading', { name: 'A note for our testers', exact: true });
    const notice = page.getByRole('dialog', { name: 'A note for our testers' });
    const acknowledge = page.getByRole('button', { name: 'I understand', exact: true });
    const signIn = page.locator('#loginForm');
    const update = page.getByRole('dialog', { name: 'Update Required' });

    await page.goto(origin + '/index.html');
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
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 321 &&
      bounds.y >= -1 && bounds.y + bounds.height <= 361, 'Button must fit on a short phone screen');
    await acknowledge.focus();
    await page.keyboard.press('Enter');
    await signIn.waitFor();
    await update.waitFor();
    assert.equal(await heading.count(), 0);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), noticeKey), '1');
    assert.equal(await page.evaluate(() => window.authStarts), 1);
    assert.ok(policyChecks > 0);
    await page.keyboard.press('Escape');
    assert.equal(await update.isVisible(), true);

    updateAvailable = false;
    await update.getByRole('button', { name: 'Update Now' }).click();
    await page.waitForURL(url => url.searchParams.has('update'));
    await signIn.waitFor();
    assert.equal(await heading.count(), 0);
    assert.equal(await update.count(), 0);

    await page.evaluate(key => localStorage.setItem(key, '0'), noticeKey);
    const checksBeforeReload = policyChecks;
    await page.reload();
    await heading.waitFor();
    assert.equal(await signIn.count(), 0);
    assert.equal(policyChecks, checksBeforeReload);
    await acknowledge.click();
    await signIn.waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), noticeKey), '1');
    assert.deepEqual(errors, []);
    console.log('PASS ' + engine.name() + ': first launch, acknowledgment, required update and revised notice');
  } finally {
    await browser.close();
  }
}

(async () => {
  await verifyNotice(chromium);
  await verifyNotice(webkit);
})().catch(error => { console.error(error); process.exitCode = 1; });
