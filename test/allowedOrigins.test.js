import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { parseAllowedOrigins } from '../src/lib/allowedOrigins.js';

test('single origin (previous behaviour) still works', () => {
  assert.deepEqual(parseAllowedOrigins('http://localhost:8080'), ['http://localhost:8080']);
});

test('comma-separated list, whitespace tolerated', () => {
  assert.deepEqual(parseAllowedOrigins(' http://localhost:8080 , http://127.0.0.1:8080,https://wolfpack.example '), [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'https://wolfpack.example',
  ]);
});

test('IPv6 loopback origin accepted', () => {
  assert.deepEqual(parseAllowedOrigins('http://[::1]:8080'), ['http://[::1]:8080']);
});

test('unset/empty gives an empty list', () => {
  assert.deepEqual(parseAllowedOrigins(undefined), []);
  assert.deepEqual(parseAllowedOrigins(''), []);
  assert.deepEqual(parseAllowedOrigins(' , '), []);
});

test('anything that is not an exact http(s) origin aborts', () => {
  for (const bad of ['*', 'localhost:8080', 'http://localhost:8080/', 'https://a.example/admin', 'ftp://a.example', 'https://*.example', 'https://a.example?x=1', 'not a url']) {
    assert.throws(() => parseAllowedOrigins(bad), /FRONTEND_URL/, bad);
  }
});

// End-to-end: the real app, CORS decided per Origin header.
test('app allows every listed origin and still rejects others', async () => {
  const appUrl = new URL('../src/app.js', import.meta.url).href;
  const code = `
    const { default: app } = await import(${JSON.stringify(appUrl)});
    const s = app.listen(0, '127.0.0.1', () => console.log('PORT ' + s.address().port));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, NODE_ENV: 'test', JWT_SECRET: 'test-secret-not-real', DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
      FRONTEND_URL: 'http://localhost:8080,http://127.0.0.1:8080' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    let port;
    for await (const chunk of child.stdout) { const m = /PORT (\d+)/.exec(String(chunk)); if (m) { port = m[1]; break; } }
    const probe = (origin) => fetch(`http://127.0.0.1:${port}/health`, { headers: origin ? { Origin: origin } : {} });
    for (const ok of ['http://localhost:8080', 'http://127.0.0.1:8080', 'http://localhost:5173']) {
      const r = await probe(ok);
      assert.equal(r.status, 200, ok);
      assert.equal(r.headers.get('access-control-allow-origin'), ok);
    }
    assert.equal((await probe(null)).status, 200, 'no Origin');
    for (const bad of ['https://evil.example', 'http://127.0.0.1:8081', 'http://localhost', 'null']) {
      assert.equal((await probe(bad)).status, 403, bad);
    }
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});
