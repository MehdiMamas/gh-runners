import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedIds } from '../lib/allow.js';
import { verifyGithubToken } from '../lib/github.js';

test('github check returns login, caches, and rejects bad tokens', async () => {
  let calls = 0;
  const f = async (_u, o) => {
    calls++;
    return o.headers.Authorization === 'Bearer good'
      ? { ok: true, json: async () => ({ login: 'alice', id: 1 }) }
      : { ok: false };
  };
  assert.equal(await verifyGithubToken('good', f, new Set([1])), 'alice');
  assert.equal(await verifyGithubToken('good', f, new Set([1])), 'alice');
  assert.equal(calls, 1);
  assert.equal(await verifyGithubToken('bad', f), null);
});

test('an account that is not allowed is refused, and asked about once', async () => {
  let calls = 0;
  const f = async () => {
    calls++;
    return { ok: true, json: async () => ({ login: 'mallory', id: 2 }) };
  };
  assert.equal(await verifyGithubToken('stranger', f), null);
  assert.equal(await verifyGithubToken('stranger', f), null);
  assert.equal(calls, 1);
});

test('an empty list lets nobody in', async () => {
  const f = async () => ({ ok: true, json: async () => ({ login: 'a', id: 1 }) });
  assert.equal(await verifyGithubToken('nobody', f, new Set()), null);
});

test('ALLOWED_IDS holds account ids', () => {
  assert.deepEqual([...allowedIds('12, 34')], [12, 34]);
  for (const v of [undefined, '', ' , ', 'MehdiMamas', '-1', '0']) assert.equal(allowedIds(v).size, 0, String(v));
});
