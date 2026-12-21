import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixMusicLayers, fixSyrinscapeMusic, indexedToArray, nameFromSrc, normalizeActiveState, normalizeOneShot, normalizeSoundscape, normalizeSoundscapes, parseSrcList, splitLongEffects } from '../scripts/model.js';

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
  assert.deepEqual(st.combat, { previousId: null, previousTracks: ['t1'], previousDirected: null, previousExtra: [] });
  assert.deepEqual(normalizeActiveState(undefined), { id: null, master: 1, mix: {}, extra: [], off: [], paused: [], combat: null });
  const withExtra = normalizeActiveState({ extra: [{ src: 'rain.ogg', ref: 'Playlist.a.PlaylistSound.b' }, { src: '' }] });
  assert.equal(withExtra.extra.length, 1, 'layers without a file are dropped');
  assert.equal(withExtra.extra[0].ref, 'Playlist.a.PlaylistSound.b');
});

test('indexedToArray orders numeric keys', () => {
  assert.deepEqual(indexedToArray({ 1: 'b', 0: 'a', 10: 'c', x: 'no' }), ['a', 'b', 'c']);
  assert.deepEqual(indexedToArray(['a']), ['a']);
  assert.deepEqual(indexedToArray(null), []);
});

test('loops filed as spot effects become switched-off layers; short effects stay', () => {
  const scape = normalizeSoundscape({
    id: 's',
    name: 'Courtyard',
    layers: [{ name: 'Day', src: 'day.ogg' }],
    oneShots: [
      { name: 'Trolls And Hounds', srcs: ['trolls.ogg'] },
      { name: 'Mixed', srcs: ['bark.ogg', 'day.ogg'] },
      { name: 'Giant attack', srcs: ['syrinscape:e:1'] },
    ],
  });
  const long = new Set(['trolls.ogg', 'day.ogg']);
  const { scape: out, moved } = splitLongEffects(scape, (src) => long.has(src));
  assert.equal(moved, 2);
  assert.deepEqual(out.oneShots.map((o) => [o.name, o.srcs]), [['Mixed', ['bark.ogg']], ['Giant attack', ['syrinscape:e:1']]]);
  const trolls = out.layers.find((l) => l.src === 'trolls.ogg');
  assert.equal(trolls.enabled, false);
  // day.ogg is already a layer, so it isn't added twice.
  assert.equal(out.layers.filter((l) => l.src === 'day.ogg').length, 1);
  assert.equal(splitLongEffects(out, (src) => long.has(src)).moved, 0);
});

test('music among the ambience layers is switched off, or becomes the music when there is none', () => {
  const withMusic = normalizeSoundscape({
    id: 'a',
    name: 'Ruins',
    music: { playlistId: 'P' },
    layers: [{ name: 'Ruins', src: 'ruins.ogg' }, { name: 'Uneasy Moments', src: 'uneasy.ogg', ref: 'Playlist.X.PlaylistSound.Y' }],
  });
  const isMusic = (src) => src === 'uneasy.ogg';
  const a = fixMusicLayers(withMusic, isMusic);
  assert.equal(a.changed, 1);
  assert.deepEqual(a.scape.layers.map((l) => l.enabled), [true, false]);
  assert.equal(a.scape.music.playlistId, 'P');
  const b = fixMusicLayers(normalizeSoundscape({ ...withMusic, music: {} }), isMusic);
  assert.equal(b.scape.music.trackUuid, 'Playlist.X.PlaylistSound.Y');
  assert.equal(fixMusicLayers(a.scape, isMusic).changed, 0);
});

test('Syrinscape music moves from the layers to the music slot', () => {
  const scape = normalizeSoundscape({
    id: 's',
    name: 'Tavern',
    syrinscape: { layers: [{ sid: 'e:1', name: 'Crowd' }, { sid: 'e:2', name: 'Bardic lutist' }] },
  });
  const isMusic = (sid) => sid === 'e:2';
  const a = fixSyrinscapeMusic(scape, isMusic);
  assert.equal(a.changed, 1);
  assert.equal(a.scape.music.trackUuid, 'syrinscape:e:2');
  assert.deepEqual(a.scape.syrinscape.layers.map((l) => l.sid), ['e:1']);
  // With music of its own, the soundscape keeps it.
  const b = fixSyrinscapeMusic(normalizeSoundscape({ ...scape, music: { playlistId: 'P' } }), isMusic);
  assert.equal(b.scape.music.playlistId, 'P');
  assert.equal(b.scape.music.trackUuid, null);
});
