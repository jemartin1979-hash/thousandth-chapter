'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {booksRunKeyLoader} = require('../functions-pricing/booksrun-key');

test('secret access is lazy, restricted to the one approved resource, bounded and never cached as a value', async () => {
  const calls = []; let clients = 0;
  const load = booksRunKeyLoader(() => {
    clients++;
    return {accessSecretVersion: async (...args) => { calls.push(args); return [{payload: {data: Buffer.from('value-' + calls.length)}}]; }};
  });
  assert.equal(clients, 0);
  assert.equal(await load(), 'value-1');
  assert.equal(await load(), 'value-2');
  assert.equal(clients, 1);
  assert.deepEqual(calls, [
    [{name: 'projects/thousandth-chapter-dev/secrets/BOOKSRUN_API_KEY/versions/latest'}, {timeout: 5000, retry: null}],
    [{name: 'projects/thousandth-chapter-dev/secrets/BOOKSRUN_API_KEY/versions/latest'}, {timeout: 5000, retry: null}]
  ]);
});

test('missing, empty and invalid payloads fail instead of inventing a pricing key', async () => {
  for (const payload of [undefined, {}, {data: Buffer.alloc(0)}, {data: Buffer.from([0xff])}, {data: Buffer.from('x'.repeat(4097))}]) {
    const load = booksRunKeyLoader(() => ({accessSecretVersion: async () => [{payload}]}));
    await assert.rejects(load());
  }
});

test('standard REST base64 payloads are decoded without changing the secret target', async () => {
  const load = booksRunKeyLoader(() => ({accessSecretVersion: async () => [{payload: {data: Buffer.from('fixture-value').toString('base64')}}]}));
  assert.equal(await load(), 'fixture-value');
});
