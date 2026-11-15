import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrustProxy } from '../src/lib/trustProxy.js';

test('unset/empty TRUST_PROXY keeps the Express default', () => {
  for (const v of [undefined, null, '', '   ']) assert.equal(parseTrustProxy(v), null);
});

test('accepts explicit IPs, CIDR ranges and named ranges', () => {
  assert.deepEqual(parseTrustProxy('172.30.80.10'), ['172.30.80.10']);
  assert.deepEqual(parseTrustProxy(' 172.30.80.10 , 10.0.0.0/8,fd00::/8 '), ['172.30.80.10', '10.0.0.0/8', 'fd00::/8']);
  assert.deepEqual(parseTrustProxy('loopback'), ['loopback']);
});

test('rejects values that would trust arbitrary clients', () => {
  for (const v of ['true', 'TRUE', '1', '2', '*', 'all', '0.0.0.0/0', '::/0', 'nginx', '172.30.80.10/33', '172.30.80/24', '1.2.3.4/x', '1.2.3.4/8/2']) {
    assert.throws(() => parseTrustProxy(v), /TRUST_PROXY/, `should reject ${v}`);
  }
});
