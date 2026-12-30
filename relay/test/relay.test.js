import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createRelay } from '../lib/relay.js';

const A = 'a'.repeat(16);
const B = 'b'.repeat(16);
const C = 'c'.repeat(16);
const TOKENS = { tok1: 'alice', tok2: 'alice', tokb: 'bob' };

async function start(opts = {}) {
  const server = createRelay({ verify: async (t) => TOKENS[t] || null, waitMs: 200, ...opts });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  const close = () => {
    server.relayClose();
    server.close();
    server.closeAllConnections();
  };
  return { port, close };
}

function open(port, role, self, peer, token = 'tok1') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/link?role=${role}&self=${self}&peer=${peer}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  ws.msgs = [];
  ws.on('message', (d, bin) => ws.msgs.push({ d, bin }));
  ws.closed = new Promise((r) => ws.on('close', (code, reason) => r({ code, reason: reason.toString() })));
  ws.on('error', () => {});
  return ws;
}
const status = (ws) =>
  new Promise((r) => {
    ws.on('unexpected-response', (_q, res) => r(res.statusCode));
    ws.on('open', () => r(101));
  });
const nextMsg = async (ws) => {
  while (!ws.msgs.length) await new Promise((r) => setTimeout(r, 5));
  return ws.msgs.shift();
};

async function paired(port, opts = {}) {
  const d = open(port, 'dial', A, B);
  const a = open(port, 'accept', B, A);
  assert.equal((await nextMsg(d)).d.toString(), 'paired');
  assert.equal((await nextMsg(a)).d.toString(), 'paired');
  return { d, a };
}

test('health returns ok', async () => {
  const s = await start();
  const r = await fetch(`http://127.0.0.1:${s.port}/api/health`);
  assert.equal(await r.text(), 'ok');
  s.close();
});

test('pairs and sends paired text to both sides', async () => {
  const s = await start();
  const { d, a } = await paired(s.port);
  d.close();
  a.close();
  s.close();
});

test('forwards binary both ways, including 512 KiB', async () => {
  const s = await start();
  const { d, a } = await paired(s.port);
  d.send(Buffer.from([1, 2, 3]));
  const m1 = await nextMsg(a);
  assert.ok(m1.bin);
  assert.deepEqual([...m1.d], [1, 2, 3]);
  const big = Buffer.alloc(512 * 1024, 7);
  a.send(big);
  const m2 = await nextMsg(d);
  assert.ok(m2.bin);
  assert.equal(Buffer.compare(m2.d, big), 0);
  d.send(big);
  assert.equal(Buffer.compare((await nextMsg(a)).d, big), 0);
  s.close();
});

test('closes 4408 after the wait with no partner', async () => {
  const s = await start({ waitMs: 200 });
  const t = Date.now();
  const d = open(s.port, 'dial', A, B);
  const c = await d.closed;
  assert.equal(c.code, 4408);
  assert.equal(c.reason, 'no partner');
  assert.ok(Date.now() - t >= 150);
  s.close();
});

test('401 on a bad token and on a missing token', async () => {
  const s = await start();
  assert.equal(await status(open(s.port, 'dial', A, B, 'nope')), 401);
  assert.equal(await status(open(s.port, 'dial', A, B, null)), 401);
  s.close();
});

test('400 on a bad id or role', async () => {
  const s = await start();
  assert.equal(await status(open(s.port, 'dial', 'XYZ', B)), 400);
  assert.equal(await status(open(s.port, 'dial', A.toUpperCase(), B)), 400);
  assert.equal(await status(open(s.port, 'dial', A, 'b'.repeat(15))), 400);
  assert.equal(await status(open(s.port, 'listen', A, B)), 400);
  s.close();
});

test('closing one side closes the other', async () => {
  const s = await start();
  const { d, a } = await paired(s.port);
  d.close(1000);
  await a.closed;
  const { d: d2, a: a2 } = await paired(s.port);
  a2.close(1000);
  await d2.closed;
  s.close();
});

test('different logins do not pair', async () => {
  const s = await start({ waitMs: 150 });
  const d = open(s.port, 'dial', A, B, 'tok1');
  const a = open(s.port, 'accept', B, A, 'tokb');
  assert.equal((await d.closed).code, 4408);
  assert.equal((await a.closed).code, 4408);
  s.close();
});

test('a second dial for the same key replaces the older one', async () => {
  const s = await start({ waitMs: 2000 });
  const d1 = open(s.port, 'dial', A, B);
  await status(d1);
  const d2 = open(s.port, 'dial', A, B, 'tok2');
  assert.equal((await d1.closed).code, 4409);
  const a = open(s.port, 'accept', B, A);
  assert.equal((await nextMsg(d2)).d.toString(), 'paired');
  assert.equal((await nextMsg(a)).d.toString(), 'paired');
  s.close();
});

test('limit: 20 waiting per login (429 on the 21st)', async () => {
  const s = await start({ waitMs: 5000, maxWaitingPerLogin: 3 });
  const ids = ['1', '2', '3', '4'].map((c) => c.repeat(16));
  const ws = [];
  for (const id of ids.slice(0, 3)) {
    const w = open(s.port, 'dial', A, id);
    assert.equal(await status(w), 101);
    ws.push(w);
  }
  assert.equal(await status(open(s.port, 'dial', A, ids[3])), 429);
  // another login is unaffected
  assert.equal(await status(open(s.port, 'dial', A, ids[3], 'tokb')), 101);
  s.close();
});

test('limit: 4 sockets per (login, pair)', async () => {
  const s = await start({ waitMs: 5000, maxPerPair: 4 });
  const { d, a } = await paired(s.port);
  const x = open(s.port, 'dial', A, B);
  assert.equal(await status(x), 101);
  const y = open(s.port, 'accept', B, A);
  assert.equal(await status(y), 101);
  assert.equal(await status(open(s.port, 'dial', A, B)), 429);
  // a different pair of the same login is fine
  assert.equal(await status(open(s.port, 'dial', A, C)), 101);
  s.close();
});

test('default limits are 20 waiting and 4 per pair, 1 MiB payload', async () => {
  const { DEFAULTS } = await import('../lib/relay.js');
  assert.equal(DEFAULTS.maxWaitingPerLogin, 20);
  assert.equal(DEFAULTS.maxPerPair, 4);
  assert.equal(DEFAULTS.maxPayload, 1024 * 1024);
  assert.equal(DEFAULTS.waitMs, 30000);
});

test('a message over 1 MiB closes the link', async () => {
  const s = await start();
  const { d, a } = await paired(s.port);
  d.send(Buffer.alloc(1024 * 1024 + 1));
  assert.equal((await d.closed).code, 1009);
  await a.closed;
  s.close();
});
