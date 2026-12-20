import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANALYSIS_VERSION, FEATURES } from '../scripts/audio-features.js';

const shipped = JSON.parse(readFileSync(new URL('../data/known-tracks.json', import.meta.url), 'utf8'));

test('shipped analysis: module files with a size and a current result each', () => {
  const entries = Object.entries(shipped.tracks);
  assert.ok(entries.length > 500);
  for (const [path, entry] of entries) {
    assert.match(path, /^modules\/[^/]+\/.+\.\w+$/, path);
    assert.ok(Number.isInteger(entry[0]) && entry[0] > 0, path);
    assert.equal(entry[1].length, FEATURES.length, path);
    // Out of date after an analysis change: rebuild with tools/build-known-tracks.py.
    assert.equal(entry[1].at(-1), ANALYSIS_VERSION, path);
  }
});

test('shipped analysis leaves out personal and local packs', () => {
  assert.ok(!Object.keys(shipped.tracks).some((p) => p.startsWith('modules/fantasy-complete-merged/') || p.startsWith('modules/sounder/')));
});
