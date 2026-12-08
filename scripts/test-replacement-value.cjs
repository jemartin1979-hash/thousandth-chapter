const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const app = readFileSync(require.resolve('../app.js'), 'utf8');
const context = vm.createContext({
  URL,
  navigator: { onLine: true },
  modal: { open: true },
  cloudUser: { uid: 'reader' },
  document: { createElement: () => ({}) }
});
const functions = app.split('\n').filter(line => /^function (cleanISBN|validISBN|normISBN)\(/.test(line));
const media = app.match(/^const media=.*$/m)[0];
const money = app.slice(app.indexOf(', money=v=>Number(') + 8, app.indexOf(', known=v=>'));
vm.runInContext([...functions, media, 'const money='+money,
  app.slice(app.indexOf('const replacementGrades='), app.indexOf('function bookDetailFields('))].join('\n'), context);

const isbn = '9780140327243';
const quote = { isbn, country: 'US', currency: 'USD', source: 'BooksRun', condition: 'used', seller: 'BooksRun',
  itemCents: 799, shippingCents: 350, totalCents: 1149, quotedAt: '2026-12-07T12:00:00.000Z', url: 'https://booksrun.com/books/buy' };
const response = async () => ({quote});
function editor(initial, lookup = response) {
  const book = { isbn: '0-14-032724-X', format: 'Paperback', title: 'Matilda', ...initial };
  const names = ['isbn', 'condition', 'edition', 'format', 'signed', 'firstEdition', 'arc', 'title', 'author', 'replacementValue'];
  const elements = Object.fromEntries(names.map(name => [name, ['signed','firstEdition','arc'].includes(name)
    ? {name, type: 'checkbox', checked: !!book[name]} : {name, type: 'text', value: book[name] || ''}]));
  const find = {}, apply = {}, status = {textContent:'', replaceChildren(text, link) { this.textContent = text + link.textContent }};
  const controls = {'#getReplacementQuote': find, '#applyReplacementQuote': apply, '#replacementQuoteStatus': status};
  const events = new Map();
  const form = {elements, isConnected: true, querySelector: id => controls[id], addEventListener: (type, fn) => events.set(type, fn)};
  const ui = {amount: elements.replacementValue, find, apply, status, dirty: false, form,
    change(name, value) {
      const input = elements[name];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      events.get('input')({target:input});
    }, submit() { events.get('submit')() }};
  ui.evidence = context.bindReplacementQuote(form, book, () => { ui.dirty = true }, lookup);
  return ui;
}
async function test() {
  const requests = [];
  const ui = editor({}, async request => { requests.push({...request}); return {quote} });
  await ui.find.onclick();
  assert.deepEqual(requests, [{isbn, country:'US', condition:'any'}]);
  assert.equal(ui.amount.value, '11.49');
  assert.match(ui.status.textContent, /\$7\.99 book \+ \$3\.50 US standard shipping = \$11\.49 before tax/);
  assert.match(ui.status.textContent, /used, grade unspecified.*2026-12-07/);
  assert.equal(ui.evidence(), quote);
  assert.equal(ui.dirty, true);
  ui.submit();
  assert.equal(ui.evidence(), quote);
  ui.change('replacementValue', '12.00');
  assert.equal(ui.evidence(), null);

  const replacement = editor({replacementValue:'25'});
  await replacement.find.onclick();
  assert.equal(replacement.amount.value, '25');
  assert.equal(replacement.evidence(), null);
  assert.equal(replacement.apply.hidden, false);
  replacement.apply.onclick();
  assert.equal(replacement.amount.value, '11.49');
  assert.equal(replacement.evidence(), quote);
  const saved = editor({replacementValue:'11.49', replacementQuote:quote});
  assert.match(saved.status.textContent, /Saved estimate/);
  assert.equal(saved.evidence(), quote);
  saved.change('signed', true);
  assert.equal(saved.evidence(), null);

  const graded = editor({condition:'Like-New'}, async request => {
    assert.equal(request.condition, 'used');
    assert.equal(request.grade, 'like new');
    return {quote:{...quote, grade:'like new'}};
  });
  await graded.find.onclick();
  assert.equal(graded.evidence().grade, 'like new');
  assert.match(graded.status.textContent, /used, like new/);

  for (const [initial, invalid] of [
    [{condition:'very good'}, quote],
    [{condition:'new'}, quote],
    [{}, {...quote, totalCents:100}],
    [{}, {...quote, isbn:'9780439554930'}],
    [{}, {...quote, url:'https://booksrun.com.example.org/buy'}],
    [{}, {...quote, currency:'EUR'}],
    [{}, {...quote, shippingCents:null}]
  ]) {
    const invalidEditor = editor(initial, async () => ({quote:invalid}));
    await invalidEditor.find.onclick();
    assert.equal(invalidEditor.amount.value, '');
    assert.equal(invalidEditor.evidence(), null);
  }
  for (const copy of [{isbn:'invalid'}, {format:'eBook'}, {signed:true}, {firstEdition:true}, {arc:true}, {edition:'Limited Edition'}, {condition:'poor'}]) {
    let count = 0;
    const blocked = editor(copy, async () => { count++; return {quote} });
    await blocked.find.onclick();
    assert.equal(count, 0);
    assert.ok(blocked.status.textContent);
  }
  const missing = editor({replacementValue:'8'}, async () => ({quote:null}));
  await missing.find.onclick();
  assert.match(missing.status.textContent, /No matching offer/);
  assert.equal(missing.amount.value, '8');
  const failed = editor({replacementValue:'8'}, async () => { throw Error('provider unavailable') });
  await failed.find.onclick();
  assert.match(failed.status.textContent, /unavailable/);
  assert.equal(failed.amount.value, '8');
  context.navigator.onLine = false;
  await failed.find.onclick();
  assert.match(failed.status.textContent, /offline/);
  context.navigator.onLine = true;

  for (const change of [
    view => { view.change('replacementValue','31'); view.change('replacementValue','') },
    view => view.change('isbn', '9780439554930'),
    view => view.change('condition', 'new'),
    view => { view.form.isConnected = false },
    view => { context.modal.open = false },
    view => view.submit()
  ]) {
    let reply;
    const view = editor({}, () => new Promise(resolve => {reply = resolve}));
    const pending = view.find.onclick();
    change(view);
    reply({quote});
    await pending;
    assert.equal(view.amount.value, '');
    assert.equal(view.evidence(), null);
    context.modal.open = true;
  }
  const stale = editor({replacementValue:'25'});
  await stale.find.onclick();
  stale.change('edition','special');
  stale.apply.onclick();
  assert.equal(stale.amount.value, '25');
  assert.equal(stale.evidence(), null);
}
test().then(() => console.log('Replacement-value editor tests passed')).catch(error => {console.error(error); process.exitCode = 1});
