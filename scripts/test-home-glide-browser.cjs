const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, webkit } = require('playwright');

const app = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const glide = app.slice(app.indexOf('function startHomeGlide('), app.indexOf('function populateHomeShelves('));

async function check(engine, platform) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<div class="dash-shelf">' + '<button class="dash-book">Book</button>'.repeat(6) + '</div>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: glide });
    const result = await page.evaluate(platform => {
      document.documentElement.classList.add(platform);
      const shelf = document.querySelector('.dash-shelf');
      let frame;
      window.requestAnimationFrame = callback => { frame = callback; };
      startHomeGlide(shelf);
      const card = shelf.querySelector('.dash-book');
      const position = () => card.getBoundingClientRect().left;
      const initial = position();
      frame(100);
      frame(116);
      const first = initial - position();
      frame(132);
      const second = initial - position();
      const nativeScroll = shelf.scrollLeft;
      shelf.dispatchEvent(new Event('touchstart'));
      return { first, second, nativeScroll, stopped: shelf.firstElementChild.style.transform === '' };
    }, platform);
    assert.ok(Math.abs(result.first - 0.4) < 0.01 && Math.abs(result.second - 0.8) < 0.01, JSON.stringify(result));
    assert.equal(result.nativeScroll, 0);
    assert.equal(result.stopped, true);
  } finally {
    await browser.close();
  }
}

(async () => {
  await check(chromium, 'native-android');
  await check(webkit, 'native-ios');
  console.log('PASS: Home carousel renders visible fractional movement under Android and iOS styling');
})().catch(error => { console.error(error); process.exitCode = 1; });
