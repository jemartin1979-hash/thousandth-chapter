const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const app = fs.readFileSync('app.js', 'utf8');
const glide = app.slice(app.indexOf('function startHomeGlide('), app.indexOf('function populateHomeShelves('));

class Element extends EventTarget {
  children = [];
  style = {};
  classList = new Set();
  clientWidth = 100;
  isConnected = true;
  scrollWrites = 0;
  #scrollLeft = 0;

  get scrollLeft() { return this.#scrollLeft; }
  set scrollLeft(value) { this.scrollWrites++; this.#scrollLeft = Math.round(value); }
  append(...children) {
    for (const child of children) {
      if (child.parent) child.parent.children = child.parent.children.filter(node => node !== child);
      this.children.push(child);
      child.parent = this;
    }
  }
  setAttribute() {}
  cloneNode() { return new Element(); }
  getBoundingClientRect() { return { width: 200 }; }
  contains(target) { return target === this || this.children.includes(target); }
}

function scenario(reducedMotion = false) {
  const document = Object.assign(new EventTarget(), { hidden: false, createElement: () => new Element() });
  const shelf = new Element();
  shelf.classList.remove = shelf.classList.delete;
  shelf.append(new Element(), new Element());
  let nextFrame;
  const context = {
    document,
    window: { matchMedia: () => ({ matches: reducedMotion }) },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { nextFrame = callback; },
    cancelAnimationFrame: () => { nextFrame = undefined; },
    shelf,
  };
  vm.runInNewContext(glide + '\nstartHomeGlide(shelf);', context);
  return { document, shelf, tick: time => nextFrame(time), track: shelf.children[0] };
}

test('automatic sliding moves on every fractional frame and loops without native scrolling', () => {
  const { shelf, track, tick } = scenario();
  const readPosition = () => -Number(track.style.transform.match(/translate3d\((.*?)px/)[1]);
  tick(100);
  const writes = shelf.scrollWrites;
  let previous = 0;
  for (let i = 1; i <= 510; i++) {
    tick(100 + i * 16);
    const position = readPosition();
    const distance = (position - previous + 200) % 200;
    assert.ok(Math.abs(distance - 0.4) < 1e-9, 'Expected 0.4px every 16ms, including at the loop');
    previous = position;
  }
  assert.equal(shelf.scrollWrites, writes);
  assert.equal(shelf.scrollLeft, 0);
});

test('touch hands the current position to native scrolling and resumes from the manual position', () => {
  const { document, shelf, track, tick } = scenario();
  tick(100);
  tick(150);
  shelf.dispatchEvent(new Event('touchstart'));
  assert.equal(shelf.scrollLeft, 1);
  assert.equal(track.style.transform, '');
  shelf.scrollLeft = 42;
  tick(200);
  assert.equal(shelf.scrollLeft, 42);
  document.dispatchEvent(new Event('pointerdown'));
  assert.equal(shelf.scrollLeft, 0);
  assert.equal(track.style.transform, 'translate3d(-42px,0,0)');
});

test('reduced motion keeps the original manual row', () => {
  const { shelf } = scenario(true);
  assert.equal(shelf.children.length, 2);
  assert.equal(shelf._ttcStopGlide, undefined);
});
