import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  indexedToArray,
  nameFromSrc,
  normalizeActiveState,
  normalizeOneShot,
  normalizeSoundscape,
  normalizeSoundscapes,
  parseSrcList,
} from '../scripts/model.js';

test('parseSrcList trims, drops blanks and duplicates', () => {
  assert.deepEqual(parseSrcList('a.ogg\r\n  b.ogg \n\n a.ogg'), ['a.ogg', 'b.ogg']);
  assert.deepEqual(parseSrcList(['x', ' ', 'x', 'y']), ['x', 'y']);
  assert.deepEqual(parseSrcList(undefined), []);
});

test('nameFromSrc makes readable names', () => {
  assert.equal(nameFromSrc('sounds/forest_birds-01.ogg'), 'forest birds 01');
  assert.equal(nameFromSrc('a/Rain%20Heavy.mp3'), 'Rain Heavy');
  assert.equal(nameFromSrc(''), 'Sound');
});

test('normalizeSoundscape fills defaults and clamps values', () => {
  const s = normalizeSoundscape({
    name: '  Forest ',
    fade: 99,
    layers: [{ src: 'wind.ogg', volume: 4 }],
    oneShots: [{ srcs: 'owl.ogg\nowl2.ogg', minDelay: 90, maxDelay: 10, volume: -1 }],
  });
  assert.equal(s.name, 'Forest');
  assert.equal(s.fade, 30);
  assert.equal(s.music.playlistId, null);
  assert.equal(s.layers[0].volume, 1);
  assert.equal(s.layers[0].name, 'wind');
  assert.equal(s.layers[0].enabled, true);
  assert.equal(s.oneShots[0].minDelay, 10, 'min/max are swapped when reversed');
  assert.equal(s.oneShots[0].maxDelay, 90);
  assert.equal(s.oneShots[0].volume, 0);
  assert.deepEqual(s.oneShots[0].srcs, ['owl.ogg', 'owl2.ogg']);
  assert.ok(s.id.length === 16);
});

test('normalizeOneShot keeps delays inside limits', () => {
  const o = normalizeOneShot({ minDelay: 0, maxDelay: 99999 });
  assert.equal(o.minDelay, 1);
  assert.equal(o.maxDelay, 3600);
});

test('normalizeSoundscapes drops junk and duplicate ids', () => {
  const list = normalizeSoundscapes([{ id: 'a' }, null, 'x', { id: 'a', name: 'dup' }, { id: 'b' }]);
  assert.deepEqual(
    list.map((s) => s.id),
    ['a', 'b'],
  );
  assert.deepEqual(normalizeSoundscapes('nope'), []);
});

test('normalizeActiveState cleans mix and combat memory', () => {
  const st = normalizeActiveState({ id: 'a', master: 2, mix: { l1: 0.5, l2: 'bad', l3: 9 }, combat: { previousId: '', previousTracks: ['t1'] } });
  assert.equal(st.master, 1);
  assert.deepEqual(st.mix, { l1: 0.5, l3: 1 });
  assert.deepEqual(st.combat, { previousId: null, previousTracks: ['t1'], previousExtra: [] });
  assert.deepEqual(normalizeActiveState(undefined), { id: null, master: 1, mix: {}, extra: [], combat: null });
  const withExtra = normalizeActiveState({ extra: [{ src: 'rain.ogg', ref: 'Playlist.a.PlaylistSound.b' }, { src: '' }] });
  assert.equal(withExtra.extra.length, 1, 'layers without a file are dropped');
  assert.equal(withExtra.extra[0].ref, 'Playlist.a.PlaylistSound.b');
});

test('indexedToArray orders numeric keys', () => {
  assert.deepEqual(indexedToArray({ 1: 'b', 0: 'a', 10: 'c', x: 'no' }), ['a', 'b', 'c']);
  assert.deepEqual(indexedToArray(['a']), ['a']);
  assert.deepEqual(indexedToArray(null), []);
});
