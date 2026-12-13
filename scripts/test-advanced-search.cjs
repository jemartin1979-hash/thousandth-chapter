'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync('app.js', 'utf8');
const search = app.slice(app.indexOf('function cleanISBN('), app.indexOf('let scanIdle='));
const standard = '9781662523298';
const special = '9781662545634';
const live = process.argv.includes('--live');
const calls = [];
let scenario = 'fallback';

function element() {
  return {
    children: [], isConnected: true,
    set innerHTML(value) { this.html = value; this.children = []; },
    append(child) { this.children.push(child); },
    setAttribute() {}
  };
}
const out = element();
const unrelated = Array.from({length: 15}, (_, i) => ({
  title: 'Stars having peculiar spectra ' + i, author_name: ['Williamina Fleming']
}));

function volume(isbn, id, title = 'Peculiar Stars') {
  return {id, volumeInfo: {title, authors: ['Rebecca Yarros'], industryIdentifiers: [{type: 'ISBN_13', identifier: isbn}]}};
}

function feedEdition(isbn, id) {
  return {
    'dc$title': [{$t: 'Peculiar Stars'}], 'dc$creator': [{$t: 'Rebecca Yarros'}],
    'dc$identifier': [{$t: id}, {$t: 'ISBN:' + isbn}]
  };
}

async function fixture(url) {
  const u = new URL(url);
  calls.push(u);
  if (scenario === 'outage') throw Error('offline');
  const json = data => ({ok: true, json: async () => data});
  if (u.hostname === 'www.googleapis.com') {
    if (scenario === 'limited') return {ok: false, status: 429};
    assert.equal(u.searchParams.get('showPreorders'), 'true');
    const q = u.searchParams.get('q');
    if (scenario === 'broaden' && q === 'Peculiar Stars Rebecca Yarros') {
      return json({totalItems: 1, items: [volume(standard, 'n4r70QEACAAJ')]});
    }
    if (scenario === 'preorder') return json({totalItems: 1, items: [
      {volumeInfo: {title: 'A Forthcoming Novel'}, saleInfo: {saleability: 'FOR_PREORDER'}}
    ]});
    return json({totalItems: 0, items: []});
  }
  if (u.hostname === 'openlibrary.org') {
    if (u.pathname === '/api/books') return json({});
    if (scenario === 'edition') {
      return json({numFound: 1, docs: [{title: 'Peculiar Stars', isbn: ['0000000000'],
        author_name: ['Rebecca Yarros'], editions: {docs: [
          {title: 'Peculiar Stars', key: '/books/OL123M', isbn: [standard, '1662523297']},
          {title: 'Peculiar Stars', key: '/books/OL124M', isbn: [special]}
        ]}}]});
    }
    return json({numFound: unrelated.length, docs: unrelated});
  }
  assert.equal(u.origin, 'https://books.google.com');
  return json({feed: {'openSearch$totalResults': {$t: '2'}, entry: [
    feedEdition(standard, 'n4r70QEACAAJ'), feedEdition(special, 'M6cA0gEACAAJ')
  ]}});
}

const context = vm.createContext({
  URL, URLSearchParams, AbortController, setTimeout, clearTimeout, navigator: {onLine: true},
  document: {createElement: element}, $: () => out, lookupSequence: 0, rapidActive: false,
  known: () => false, today: () => '', cover: () => '', esc: v => String(v || ''), normalizedGenre: () => '',
  fetch: live ? (url, options) => fetch(url, {...options, headers: {
    'User-Agent': 'TheThousandthChapter/'+require('../package.json').version+' (support@thethousandthchapter.com)', Accept: 'application/json'
  }}) : fixture
});
if(!live)context.TTC_GOOGLE_BOOKS_API_KEY='fixture-key';
vm.runInContext(search, context);
async function lookup(q, mode, author) {
  calls.length = 0;
  await context.lookup(q, mode, author);
  return vm.runInContext('activeBookSearch', context);
}
function firstEdition(state, message) {
  const row = state.results[0];
  assert.ok(row, message + ': no edition returned');
  assert.match(row.title, /^peculiar stars\b/i, message);
  assert.match(row.author, /Rebecca Yarros/i, message);
  return row;
}

async function run() {
  for (const [q, mode, author] of [
    ['Peculiar Stars', 'auto'], ['Peculiar Stars', 'title-author', 'Rebecca Yarros'],
    [standard, 'isbn'], ['1662523297', 'auto']
  ]) {
    const row = firstEdition(await lookup(q, mode, author), [q, author].filter(Boolean).join(' / '));
    if (mode === 'isbn' || q === '1662523297') assert.equal(row.isbn, standard);
    if (live) console.log('Live ' + mode + ': ' + q + ' → ' + row.title + ' / ' + row.author + ' / ' + row.isbn);
  }
  if (live) return;

  const editions = await lookup('Peculiar Stars by Rebecca Yarros', 'auto');
  assert.equal(editions.title, 'Peculiar Stars');
  assert.equal(editions.author, 'Rebecca Yarros');
  assert.equal(editions.results.filter(b => b.isbn === standard || b.isbn === special).length, 2);
  scenario = 'broaden';
  firstEdition(await lookup('Peculiar Stars', 'title-author', 'Rebecca Yarros'), 'broad fallback');
  assert.ok(calls.some(u => u.searchParams.get('q') === 'intitle:"Peculiar Stars" inauthor:"Rebecca Yarros"'));
  assert.ok(calls.some(u => u.searchParams.get('q') === 'Peculiar Stars Rebecca Yarros'));
  scenario = 'edition';
  const work = await lookup('Peculiar Stars', 'title');
  assert.deepEqual(Array.from(work.results, b => b.isbn), [standard, special]);
  assert.equal(calls.length, 2);
  scenario = 'preorder';
  const upcoming = await lookup('A Forthcoming Novel', 'title');
  assert.equal(upcoming.results[0].title, 'A Forthcoming Novel');
  assert.equal(upcoming.results[0].cover, '');
  scenario = 'outage';
  await lookup('Some novel', 'title');
  assert.match(out.html, /catalogs are unavailable/i);
  assert.ok(out.children.some(el => el.textContent === 'Retry unavailable databases'));
  scenario = 'limited';
  context.TTC_GOOGLE_BOOKS_API_KEY = 'test-client-identifier';
  firstEdition(await lookup('Peculiar Stars', 'auto'), '429 fallback');
  assert.equal(calls.filter(u => u.searchParams.has('key')).length, 1);
  assert.equal(calls.find(u => u.searchParams.has('key')).origin, 'https://www.googleapis.com');
  firstEdition(await lookup(standard, 'isbn'), 'ISBN during quota cooldown');
  assert.ok(calls.every(u => u.hostname !== 'www.googleapis.com'));
  console.log('PASS: advanced search, alternate queries, edition identity, preorders, missing covers, outages and quota cooldown');
}

run().catch(error => {console.error(error); process.exitCode = 1;});
