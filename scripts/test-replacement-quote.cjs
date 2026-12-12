'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {replacementQuoteService} = require('../functions-pricing/replacement-quote');
const {FEATURE_DOCUMENT, DEFAULT_FLAGS} = require('../functions-pricing/feature-availability-state');

const isbn = '9780134093413';
const data = {isbn, country: 'US', condition: 'any'};
const auth = {uid: 'tester', token: {email_verified: true}};
const quotedAt = '2026-12-07T20:30:00.000Z';
const day = quotedAt.slice(0, 10);
const key = 'test-key';
const payload = offers => ({result: {status: 'success', offers}});
class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function setup(offers = {}, overrides = {}) {
  const docs = new Map([['approvedUsers/tester', {enabled: true}],
    ['subscriptionEntitlements/tester', {store:'google-play', environment:'production', plan:'lifetime', revoked:false}],
    [FEATURE_DOCUMENT, {flags: {...DEFAULT_FLAGS, replacementLookup: true}, revision: 1}]]);
  const calls = [];
  const db = {
    doc: name => name,
    runTransaction: fn => fn({get: ref => ({data: () => docs.get(ref)}), set: (ref, value) => docs.set(ref, value)})
  };
  const handle = replacementQuoteService({db, project: () => 'thousandth-chapter-dev', apiKey: () => key,
    now: () => Date.parse(quotedAt), HttpsError,
    fetcher: async (url, options) => {
      calls.push({url, options});
      return {ok: true, status: 200, json: () => payload(offers)};
    }, ...overrides});
  return {handle, docs, calls, query: input => handle({auth, data: {...data, ...input}})};
}

test('ISBN-10 resolves to the canonical edition and the lowest delivered domestic purchase price', async () => {
  const direct = {shipping: 0, new: {price: '25.00'}, used: {price: '20.00'}};
  const seller = {seller: 'Bookshop', shipping: 3.99, used: {price: 10.99, condition: 'Very Good',
    cart_url: 'https://booksrun.com/user/buy/cart/add/9780134093413_7_peq:42?afk=private'}};
  const {query, calls} = setup({booksrun: direct, marketplace: [seller, {seller: 'Cheaper item', shipping: 20, used: {price: 1}}]});
  const {quote} = await query({isbn: '0-13409341-0'});
  assert.deepEqual(quote, {isbn, country: 'US', currency: 'USD', source: 'BooksRun',
    condition: 'used', grade: 'very good', itemCents: 1099, shippingCents: 399, totalCents: 1498,
    seller: 'Bookshop', quotedAt, url: 'https://booksrun.com/books/buy'});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.href, 'https://booksrun.com/api/v3/price/buy/' + isbn + '?key=' + key);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.redirect, 'error');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal((await query({condition: 'new'})).quote.totalCents, 2500);
  assert.equal((await query({condition: 'new'})).quote.shippingCents, 0);
});

test('specific grades require a graded used offer, ignoring cheaper ungraded and mismatched copies', async () => {
  const {query} = setup({booksrun: {shipping: 0, used: {price: '1.01'}, new: {price: 2}}, marketplace: [
    {seller: 'A', shipping: 0, used: {price: 3, condition: 'Acceptable'}},
    {seller: 'B', shipping: '0.50', used: {price: '4.5', condition: 'Used - LIKE-NEW'}}]});
  assert.equal((await query({condition: 'used', grade: 'like new'})).quote.totalCents, 500);
  assert.equal((await query({condition: 'used', grade: 'good'})).quote, null);
  assert.equal((await query({condition: 'used'})).quote.totalCents, 101);
});

test('rental, ebook and international categories and offers identifying another edition are excluded', async () => {
  const cart = 'https://booksrun.com/user/buy/cart/add/';
  const {query} = setup({booksrun: {shipping: 0, rent: {35: {price: 1}}, ebook: {perpetual: {price: '0.01'}},
    used: {price: 2, cart_url: cart + '0134093410:rent:30'}, new: {price: 3, cart_url: cart + isbn + ':ebook'}},
    international_shipping: [{country: 'CA', shipping: 0, used: {price: 1}}],
    marketplace: [{seller: 'Different book', shipping: 0, used: {price: 1, cart_url: cart + '9780306406157_7_a:12'}},
      {seller: 'Mismatched identifiers', shipping: 1, used: {price: 0.5, isbn13: '9780306406157'}},
      {seller: 'Currency', shipping: 0, currency: 'EUR', new: {price: 4}}]});
  assert.deepEqual(await query({}), {quote: null});
  const positive = setup({booksrun: {shipping: 0, used: {price: 2, cart_url: cart + '0134093410-11-1'}}});
  assert.equal((await positive.query({})).quote.itemCents, 200);
});

test('missing shipping, malformed money, zero item prices and out-of-stock conditions cannot produce quotes', async () => {
  for (const shipping of [undefined, null, 'free', -1, '', false, NaN, Infinity, '1.001']) {
    assert.equal((await setup({booksrun: {shipping, new: {price: 5}}}).query({})).quote, null);
  }
  for (const price of [null, -1, '0.00', false, '', '1.999', NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.equal((await setup({booksrun: {shipping: 0, used: 'none', new: {price}}}).query({})).quote, null);
  }
  assert.equal((await setup({booksrun: {shipping: '90071992547409.90', new: {price: 1}}}).query({})).quote, null);
});

test('ISBN checksum and book prefix, country and condition are validated before a lookup', async () => {
  const {query, calls} = setup();
  const invalid = [{isbn: '9780134093414'}, {isbn: '013409341X'}, {isbn: 'x-9780134093413'}, {isbn: 9780134093413},
    {isbn: '4006381333931'}, {country: undefined}, {country: 'CA'}, {condition: 'poor'}, {grade: 'fair'}, {condition: 'new', grade: 'good'}];
  for (const input of invalid) await assert.rejects(query(input), {code: 'invalid-argument'});
  assert.equal(calls.length, 0);
  await query({isbn: '067443000x'});
  assert.ok(calls[0].url.pathname.endsWith('/9780674430006'));
});

test('only authenticated, verified, enabled users in the configured project can reach the provider', async () => {
  const {handle, docs, calls} = setup();
  await assert.rejects(handle({data}), {code: 'unauthenticated'});
  await assert.rejects(handle({data, auth: {uid: 'tester', token: {email_verified: false}}}), {code: 'permission-denied'});
  docs.set('approvedUsers/tester', {enabled: false});
  await assert.rejects(handle({data, auth}), {code: 'permission-denied'});
  docs.delete('approvedUsers/tester');
  await assert.rejects(handle({data, auth}), {code: 'permission-denied'});
  assert.equal(calls.length, 0);
  await assert.rejects(setup({}, {project: () => 'other'}).query({}), {code: 'failed-precondition'});
});

test('Free, expired, unverified and revoked plans cannot spend budget or read a pricing key', async () => {
  const active = {store:'app-store', environment:'production', plan:'monthly', revoked:false, paidThroughMs:Date.parse(quotedAt)+10000};
  for (const plan of [undefined, {...active, paidThroughMs:Date.parse(quotedAt)}, {...active, plan:'annual', paidThroughMs:1},
      {...active, revoked:true}, {...active, store:'unverified'}]) {
    let secrets = 0;
    const {query, docs, calls} = setup({}, {apiKey: () => { secrets++; return key; }});
    docs.set('subscriptionEntitlements/tester', plan);
    await assert.rejects(query({}), {code:'permission-denied'});
    assert.equal(secrets, 0);
    assert.equal(calls.length, 0);
    assert.equal([...docs.keys()].some(path => path.startsWith('replacementQuoteLimitsV1/')), false);
  }
  const {query, docs, calls} = setup();
  docs.set('subscriptionEntitlements/tester', active);
  await query({});
  assert.equal(calls.length, 1);
});

test('user and shared pricing budgets reserve before lookup and reset by UTC day', async () => {
  const {query, docs, calls} = setup();
  await query({});
  const user = [...docs.keys()].find(ref => ref.startsWith('replacementQuoteLimitsV1/user-'));
  const shared = 'replacementQuoteLimitsV1/global';
  assert.deepEqual(docs.get(user), {day, count: 1});
  assert.deepEqual(docs.get(shared), {day, count: 1});
  docs.set(user, {day, count: 1000});
  await assert.rejects(query({}), {code: 'resource-exhausted'});
  docs.set(user, {day: '2026-12-06', count: 1000});
  docs.set(shared, {day, count: 5000});
  await assert.rejects(query({}), {code: 'resource-exhausted'});
  assert.equal(calls.length, 1);
  docs.set(shared, {day: '2026-12-06', count: 5000});
  await query({});
  assert.deepEqual(docs.get(shared), {day, count: 1});
  assert.deepEqual(docs.get(user), {day, count: 1});
});

test('provider failures are distinguished from a genuine empty result and never expose the key', async () => {
  const response = (status, body) => async () => ({status, ok: status === 200, json: () => body});
  const cases = [[response(429), 'resource-exhausted'], [response(403), 'unavailable'], [response(503), 'unavailable'],
    [response(200, {result: {status: 'error', message: 'Wrong API access key ' + key}}), 'unavailable'],
    [response(200, {result: {status: 'success'}}), 'unavailable'],
    [async () => { throw Error('request failed, key=' + key); }, 'unavailable'],
    [async () => ({ok: true, status: 200, json() { throw SyntaxError(key); }}), 'unavailable']];
  for (const [fetcher, code] of cases) {
    await assert.rejects(setup({}, {fetcher}).query({}), error => error.code === code && !error.message.includes(key));
  }
  assert.equal((await setup({}, {fetcher: response(200, {result: {status: 'error', message: 'Isbn not found'}})}).query({})).quote, null);
  assert.equal((await setup({}).query({})).quote, null);
  assert.equal((await setup([]).query({})).quote, null);
  await assert.rejects(setup({}, {apiKey: () => ''}).query({}), {code: 'unavailable'});
});

test('off and missing settings require no secret or provider call and consume no lookup quota', async () => {
  for (const record of [undefined, {flags: {...DEFAULT_FLAGS}, revision: 2}]) {
    let keyReads = 0;
    const f = setup({}, {apiKey: async () => { keyReads++; throw new Error('must not be called'); }});
    if (record === undefined) f.docs.delete(FEATURE_DOCUMENT); else f.docs.set(FEATURE_DOCUMENT, record);
    await assert.rejects(f.query({}), {code: 'failed-precondition'});
    assert.equal(keyReads, 0);
    assert.equal(f.calls.length, 0);
    assert.equal([...f.docs.keys()].some(path => path.startsWith('replacementQuoteLimitsV1/')), false);
  }
});

test('the persisted switch is rechecked on every request and corrupt settings fail closed', async () => {
  let keyReads = 0;
  const f = setup({}, {apiKey: async () => { keyReads++; return key; }});
  await f.query({});
  f.docs.set(FEATURE_DOCUMENT, {flags: {...DEFAULT_FLAGS}, revision: 2});
  await assert.rejects(f.query({}), {code: 'failed-precondition'});
  assert.equal(f.docs.get('replacementQuoteLimitsV1/global').count, 1);
  assert.equal(keyReads, 1);
  assert.equal(f.calls.length, 1);
  f.docs.set(FEATURE_DOCUMENT, {flags: {...DEFAULT_FLAGS, replacementLookup: 'true'}, revision: 3});
  await assert.rejects(f.query({}), {code: 'unavailable'});
  assert.equal(keyReads, 1);
});

test('authentication, approval and quota checks finish before any secret access', async () => {
  let keyReads = 0;
  const f = setup({}, {apiKey: async () => { keyReads++; return key; }});
  await assert.rejects(f.handle({data}), {code: 'unauthenticated'});
  await assert.rejects(f.query({isbn: 'invalid'}), {code: 'invalid-argument'});
  f.docs.set('approvedUsers/tester', {enabled: false});
  await assert.rejects(f.query({}), {code: 'permission-denied'});
  f.docs.set('approvedUsers/tester', {enabled: true});
  f.docs.set('replacementQuoteLimitsV1/global', {day, count: 5000});
  await assert.rejects(f.query({}), {code: 'resource-exhausted'});
  assert.equal(keyReads, 0);
  assert.equal(f.calls.length, 0);
});

test('lazy secret permission and missing-key errors are sanitized before any provider request', async () => {
  for (const apiKey of [async () => { throw new Error('secret denied: ' + key); }, async () => '', async () => null]) {
    const f = setup({}, {apiKey});
    await assert.rejects(f.query({}), error => error.code === 'unavailable' && !error.message.includes(key));
    assert.equal(f.calls.length, 0);
  }
});
