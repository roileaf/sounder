import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { KEY_BYTES, contentKey, fnv1a64 } from '../scripts/content-key.js';

test('FNV-1a 64 matches the published test vectors', () => {
  assert.equal(fnv1a64(new Uint8Array()), 'cbf29ce484222325');
  assert.equal(fnv1a64(new TextEncoder().encode('a')), 'af63dc4c8601ec8c');
  assert.equal(fnv1a64(new TextEncoder().encode('foobar')), '85944171f73967e8');
});

test('the content key reads only the first 64 KB and includes the size', () => {
  const a = new Uint8Array(KEY_BYTES + 10).fill(7);
  const b = a.slice();
  b[KEY_BYTES + 5] = 9;
  assert.equal(contentKey(a, a.length), contentKey(b, b.length));
  assert.notEqual(contentKey(a, a.length), contentKey(a, a.length + 1));
});

test('shipped hashes match the files they were built from (where installed)', () => {
  const shipped = JSON.parse(readFileSync(new URL('../data/known-tracks.json', import.meta.url), 'utf8'));
  const data = new URL('../../../', import.meta.url);
  let checked = 0;
  for (const [path, [size, , hash]] of Object.entries(shipped.tracks)) {
    const file = new URL(path, data);
    if (!existsSync(file)) continue;
    assert.equal(statSync(file).size, size, path);
    assert.equal(contentKey(readFileSync(file).subarray(0, KEY_BYTES), size), `${size}:${hash}`, path);
    if (++checked >= 25) break;
  }
});
