// Login rate limiting must key on the real visitor IP, and must not be
// bypassable by client-supplied forwarding headers.
//
// Each test builds a minimal Express app with the SAME pieces the real app
// uses -- applyTrustProxy() and createLoginLimiter() -- and talks to it over
// real HTTP on 127.0.0.1. In these tests the test client *is* the TCP peer,
// so "trusting 127.0.0.1" plays the role of "trusting the nginx container".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { applyTrustProxy } from '../src/lib/trustProxy.js';
import { createLoginLimiter, LOGIN_MAX_ATTEMPTS } from '../src/middleware/loginLimiter.js';

async function startApp(trustProxy, host = '127.0.0.1') {
  const app = express();
  applyTrustProxy(app, trustProxy);
  app.post('/api/auth/login', createLoginLimiter(), (req, res) => res.json({ ip: req.ip }));
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, host, () => resolve(s));
    s.on('error', reject);
  });
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}/api/auth/login`, close: () => new Promise((r) => server.close(r)) };
}

async function attempt(url, headers = {}) {
  const res = await fetch(url, { method: 'POST', headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ip: body.ip };
}

test('trusted proxy: each visitor IP gets its own independent allowance', async (t) => {
  const app = await startApp('127.0.0.1');
  t.after(app.close);

  const visitorA = { 'X-Forwarded-For': '203.0.113.10' };
  const visitorB = { 'X-Forwarded-For': '198.51.100.20' };

  for (let i = 1; i <= LOGIN_MAX_ATTEMPTS; i++) {
    const r = await attempt(app.url, visitorA);
    assert.equal(r.status, 200, `visitor A attempt ${i} should be allowed`);
    assert.equal(r.ip, '203.0.113.10', 'req.ip is the visitor address set by the proxy');
  }
  assert.equal((await attempt(app.url, visitorA)).status, 429, 'visitor A is blocked after the limit');

  // Visitor A exhausting its allowance must not affect visitor B.
  for (let i = 1; i <= LOGIN_MAX_ATTEMPTS; i++) {
    assert.equal((await attempt(app.url, visitorB)).status, 200, `visitor B attempt ${i} still allowed`);
  }
  assert.equal((await attempt(app.url, visitorB)).status, 429);
});

test('untrusted peer: spoofed X-Forwarded-For is ignored and cannot reset the limit', async (t) => {
  // Trust only a proxy address that is NOT the peer (like a client reaching
  // the API directly, bypassing nginx).
  const app = await startApp('172.30.80.10');
  t.after(app.close);

  for (let i = 1; i <= LOGIN_MAX_ATTEMPTS; i++) {
    const r = await attempt(app.url, { 'X-Forwarded-For': `192.0.2.${i}` });
    assert.equal(r.status, 200);
    assert.equal(r.ip, '127.0.0.1', 'forged header must not change req.ip');
  }
  const r = await attempt(app.url, { 'X-Forwarded-For': '192.0.2.250', 'X-Real-IP': '192.0.2.251', Forwarded: 'for=192.0.2.252' });
  assert.equal(r.status, 429, 'rotating spoofed headers does not bypass the limit');
});

test('trusted proxy that appends: client-forged left-hand entries are ignored', async (t) => {
  // If a client sends "X-Forwarded-For: <fake>" and a proxy APPENDS the real
  // address, only the right-most (proxy-observed) entry may be used.
  const app = await startApp('127.0.0.1');
  t.after(app.close);

  for (let i = 1; i <= LOGIN_MAX_ATTEMPTS; i++) {
    const r = await attempt(app.url, { 'X-Forwarded-For': `10.9.9.${i}, 203.0.113.77` });
    assert.equal(r.status, 200);
    assert.equal(r.ip, '203.0.113.77');
  }
  assert.equal((await attempt(app.url, { 'X-Forwarded-For': '10.9.9.200, 203.0.113.77' })).status, 429);
});

test('no TRUST_PROXY: Express default (headers ignored), same as before the fix', async (t) => {
  const app = await startApp(undefined);
  t.after(app.close);
  const r = await attempt(app.url, { 'X-Forwarded-For': '203.0.113.99' });
  assert.equal(r.ip, '127.0.0.1');
});

test('IPv4-mapped peer address (dual-stack listener) still matches the trusted IPv4 proxy', async (t) => {
  let app;
  try {
    app = await startApp('127.0.0.1', '::');
  } catch {
    t.skip('IPv6 dual-stack listener not available in this environment');
    return;
  }
  t.after(app.close);
  const r = await attempt(app.url, { 'X-Forwarded-For': '203.0.113.55' });
  assert.equal(r.ip, '203.0.113.55');
});

test('rate-limit response keeps the original message and standard headers', async (t) => {
  const app = await startApp('127.0.0.1');
  t.after(app.close);
  const h = { 'X-Forwarded-For': '203.0.113.200' };
  for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i++) await attempt(app.url, h);
  const res = await fetch(app.url, { method: 'POST', headers: h });
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'Too many login attempts. Please try again later.' });
  assert.equal(res.headers.get('ratelimit-limit'), String(LOGIN_MAX_ATTEMPTS));
});
