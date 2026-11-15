// Regression tests for GHSA-27r3-jxmh-p828 (body-parser < 2.4.0): a request
// whose Content-Encoding body is one valid compressed frame followed by
// trailing bytes could make the finished decoder throw an UNCAUGHT exception
// that terminated the process -- unauthenticated, before routing.
//
// Honest note: the crash itself could NOT be reproduced on Node 22.23.5 or
// 24.22.3 with body-parser 2.3.0 (96 encoding/charset/trailing-data/timing
// combinations), so the "does not crash" tests are guards that pass on both
// versions. The test that proves the mitigation is the 415 one: with
// `inflate: false` no compressed body ever reaches a decoder (it failed with
// 401 -- i.e. the body was inflated -- before the fix).
//
// The real app (src/app.js) runs in a CHILD process so a crash shows up as
// the child dying instead of taking the test runner down with it. No
// database is needed: the target route rejects the request (401) before any
// query, and body parsing happens before that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { gzipSync, deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', "import app from './src/app.js'; const s = app.listen(0, '127.0.0.1', () => console.log('PORT=' + s.address().port));"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          // Dummy values for this test only -- never real credentials.
          DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/test',
          JWT_SECRET: 'test-only-secret-not-used-anywhere-else-000000',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    let out = '';
    child.exitInfo = null;
    child.on('exit', (code, signal) => { child.exitInfo = { code, signal }; });
    child.stdout.on('data', (d) => {
      out += d;
      const m = /PORT=(\d+)/.exec(out);
      if (m) resolve({ child, base: `http://127.0.0.1:${m[1]}` });
    });
    child.stderr.on('data', () => {});
    child.on('error', reject);
    setTimeout(() => reject(new Error('server did not start')), 15000).unref();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendRaw(base, body, encoding) {
  try {
    const res = await fetch(`${base}/api/admin/articles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': encoding },
      body,
    });
    return res.status;
  } catch {
    return 'connection-error';
  }
}

// The trailing bytes must arrive AFTER the decoder has finished the frame
// and the response has been sent, on a connection the server keeps open:
// send the frame as one HTTP chunk, pause, then send the garbage as a second
// chunk (Transfer-Encoding: chunked, keep-alive). In body-parser < 2.4.0 the
// finished decoder is still piped to the request with no error listener, so
// that late write throws an uncaught error and the process exits.
function sendFrameThenTrailing(base, frame, encoding) {
  const { port } = new URL(base);
  return new Promise((resolve) => {
    const sock = net.connect(Number(port), '127.0.0.1', async () => {
      const chunk = (buf) => Buffer.concat([Buffer.from(buf.length.toString(16) + '\r\n'), buf, Buffer.from('\r\n')]);
      sock.write(
        'POST /api/admin/articles HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n' +
          `Content-Encoding: ${encoding}\r\nTransfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n`
      );
      sock.write(chunk(frame));
      await sleep(150);
      sock.write(chunk(Buffer.from('trailing-garbage-after-the-finished-frame')));
      sock.write('0\r\n\r\n');
      await sleep(300);
      sock.end();
    });
    sock.on('error', () => resolve());
    sock.on('close', () => resolve());
    sock.resume();
    setTimeout(() => { sock.destroy(); resolve(); }, 3000).unref();
  });
}

for (const [encoding, compress] of [['gzip', gzipSync], ['deflate', deflateSync]]) {
  test(`${encoding} body with trailing bytes does not crash the server`, async (t) => {
    const { child, base } = await startServer();
    t.after(() => child.kill());

    const frame = compress(Buffer.from('{"title":"x"}'));
    // Both delivery shapes: trailing bytes in the same chunk, and in a later one.
    await sendRaw(base, Buffer.concat([frame, Buffer.from('trailing-garbage')]), encoding);
    for (let i = 0; i < 3; i++) await sendFrameThenTrailing(base, frame, encoding);
    await sleep(500);

    assert.equal(child.exitInfo, null, `server process died: ${JSON.stringify(child.exitInfo)}`);
    const health = await fetch(`${base}/health`).then((r) => r.status).catch(() => 'down');
    assert.equal(health, 200, 'server still serves /health after the payloads');
  });
}

test('compressed request bodies are rejected with 415 (never inflated)', async (t) => {
  const { child, base } = await startServer();
  t.after(() => child.kill());
  const status = await sendRaw(base, gzipSync(Buffer.from('{"title":"x"}')), 'gzip');
  assert.equal(status, 415);
});

test('plain JSON bodies still work normally', async (t) => {
  const { child, base } = await startServer();
  t.after(() => child.kill());
  const res = await fetch(`${base}/api/admin/articles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"title":"x"}',
  });
  assert.equal(res.status, 401, 'body parsed, request reaches auth (no token) as before');
});
