import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHealthServer, readPort } from '../src/health.js';

test('ping público e readiness refletem estados distintos', async () => {
  let ready = false;
  const server = createHealthServer(() => ready);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const ping = await fetch(base + '/ping');
    assert.equal(ping.status, 200);
    assert.equal(await ping.text(), 'ok');
    assert.equal((await fetch(base + '/health')).status, 503);
    ready = true;
    assert.equal((await fetch(base + '/health')).status, 200);
    assert.equal((await fetch(base + '/missing')).status, 404);
    assert.equal((await fetch(base + '/ping', { method: 'POST' })).status, 405);
    assert.equal((await fetch(base + '/ping', { method: 'HEAD' })).status, 200);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('valida PORT', () => {
  assert.equal(readPort('10000'), 10000);
  assert.throws(() => readPort('abc'));
  assert.throws(() => readPort('70000'));
});
