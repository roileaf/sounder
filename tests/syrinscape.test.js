import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextTags, rank } from '../scripts/director.js';
import {
  catalogItems,
  compactCatalog,
  isSyrinscapeUuid,
  normalizeSyrinscapeLive,
  parseSid,
  syrinscapeKind,
  syrinscapeLiveEmpty,
} from '../scripts/syrinscape-catalog.js';

const ROWS = [
  { id: 'm:750849', type: 'mood', name: 'Music - Drumline Combat II', soundset: 'Music: Drumline combat II', subcategory: 'general-fantasy' },
  { id: 'e:1', type: 'element', sub_type: 'sfx', name: 'Rain on leaves', soundset: 'Environment: Forest Rain', subcategory: 'pathfinder' },
  { id: 'e:2', type: 'element', sub_type: 'oneshot', name: 'Thunder crack', soundset: 'Environment: Storm', subcategory: 'pathfinder' },
  { id: 'e:3', type: 'element', sub_type: 'music', name: 'Tavern jig', soundset: 'Town: Tavern', subcategory: 'sci-fi' },
  { id: 'bogus', type: 'element', name: 'Broken' },
  { id: 'e:4', type: 'element', sub_type: 'sfx' },
];

test('syrinscape kinds map onto Sounder kinds', () => {
  assert.equal(syrinscapeKind(ROWS[0]), 'mood');
  assert.equal(syrinscapeKind(ROWS[1]), 'ambience');
  assert.equal(syrinscapeKind(ROWS[2]), 'sfx');
  assert.equal(syrinscapeKind(ROWS[3]), 'music');
});

test('parseSid reads mood and element ids, rejects junk', () => {
  assert.deepEqual(parseSid('m:12'), { type: 'mood', id: '12' });
  assert.deepEqual(parseSid('e:7'), { type: 'element', id: '7' });
  assert.equal(parseSid('x:7'), null);
  assert.equal(parseSid('e:7/../stop'), null, 'ids go into URLs, so only digits pass');
});

test('compactCatalog drops rows without a valid id or name', () => {
  const compact = compactCatalog(ROWS);
  assert.equal(compact.length, 4);
  assert.deepEqual(compact[1], ['e:1', 'ambience', 'Rain on leaves', 'Environment: Forest Rain', 'pathfinder']);
  assert.deepEqual(compactCatalog(null), []);
});

test('catalog items are tagged, searchable and rankable next to playlist tracks', () => {
  const items = catalogItems(compactCatalog(ROWS));
  const rain = items.find((i) => i.sid === 'e:1');
  assert.ok(isSyrinscapeUuid(rain.uuid));
  assert.ok(rain.tags.includes('forest') && rain.tags.includes('rain'));
  assert.ok(rain.search.includes('syrinscape'));
  const ranked = rank(items, contextTags({ sceneName: 'Forest', weather: 'rain' }), { kind: 'ambience' });
  assert.equal(ranked[0].item.sid, 'e:1');
});

test('catalog items can be limited to some genres', () => {
  const items = catalogItems(compactCatalog(ROWS), { subcategories: ['pathfinder', 'general-fantasy'] });
  assert.equal(items.some((i) => i.subcategory === 'sci-fi'), false);
  assert.equal(items.length, 3);
});

test('live syrinscape state is normalized and deduped', () => {
  const live = normalizeSyrinscapeLive({ mood: { sid: 'm:1', name: 'A' }, music: { sid: 'bad' }, layers: [{ sid: 'e:1' }, { sid: 'e:1' }, null] });
  assert.deepEqual(live, { mood: { sid: 'm:1', name: 'A' }, music: null, layers: [{ sid: 'e:1', name: '' }] });
  assert.equal(syrinscapeLiveEmpty(normalizeSyrinscapeLive(undefined)), true);
  assert.equal(syrinscapeLiveEmpty(live), false);
});

test('syrinscape state gives volumes and what is playing', async () => {
  const { parseSyrinscapeState } = await import('../scripts/syrinscape-catalog.js');
  const state = parseSyrinscapeState({
    global: { volume: 1.2, music_volume: 0.5, oneshot_volume: 9, stopped: false },
    mood: { 12: { is_playing: true }, 13: { is_playing: false } },
    element: { 44: { is_playing: true }, bad: { is_playing: true } },
  });
  assert.deepEqual(state.volumes, { global: 1.2, music: 0.5, oneshot: 1.5 });
  assert.deepEqual([...state.playing].sort(), ['e:44', 'm:12']);
  assert.equal(parseSyrinscapeState(null).volumes.global, null);
});

test('live state drops what Syrinscape stopped, but not what was just started', async () => {
  const { reconcileLive } = await import('../scripts/syrinscape-catalog.js');
  const live = { mood: { sid: 'm:1', name: 'A' }, music: { sid: 'e:2', name: 'B' }, layers: [{ sid: 'e:3', name: 'C' }, { sid: 'e:4', name: 'D' }] };
  const next = reconcileLive(live, new Set(['m:1', 'e:3']), new Set(['e:4']));
  assert.equal(next.mood.sid, 'm:1');
  assert.equal(next.music, null);
  assert.deepEqual(next.layers.map((l) => l.sid), ['e:3', 'e:4']);
});

test('preview picks a sample from the element playlist', async () => {
  const { previewSampleUrl } = await import('../scripts/syrinscape-catalog.js');
  assert.equal(previewSampleUrl({ playlist: [{ sample: 'a' }, { sample: 'b' }] }, () => 0.99), 'b');
  assert.equal(previewSampleUrl({ playlist: [] }), null);
  assert.equal(previewSampleUrl(null), null);
});

test('mood elements: what plays beyond Sounder music and layers', async () => {
  const { moodElementSids } = await import('../scripts/syrinscape-catalog.js');
  const live = { mood: { sid: 'm:1' }, music: { sid: 'e:2' }, layers: [{ sid: 'e:3' }] };
  assert.deepEqual(moodElementSids(new Set(['m:1', 'e:2', 'e:3', 'e:4', 'e:5']), live), ['e:4', 'e:5']);
});

test('mood volume scales each element from its own level, never flattens them', async () => {
  const { scaleMood } = await import('../scripts/syrinscape-catalog.js');
  const base = new Map([['e:rain', 0.8], ['e:bird', 0.2], ['e:wind', 1]]);
  assert.deepEqual([...scaleMood(base, 0.5)], [['e:rain', 0.4], ['e:bird', 0.1], ['e:wind', 0.5]]);
  assert.deepEqual([...scaleMood(base, 1)], [...base]);
  assert.deepEqual([...scaleMood(base, 0)].map(([, v]) => v), [0, 0, 0]);
});

test('paused Syrinscape entries survive the sync and normalizing', async () => {
  const { normalizeSyrinscapeLive, reconcileLive } = await import('../scripts/syrinscape-catalog.js');
  const live = normalizeSyrinscapeLive({ mood: { sid: 'm:1', name: 'River', paused: true }, layers: [{ sid: 'e:2', name: 'Rain', paused: true }, { sid: 'e:3', name: 'Wind' }] });
  assert.equal(live.mood.paused, true);
  assert.equal(live.layers[1].paused, undefined);
  const next = reconcileLive(live, new Set());
  assert.equal(next.mood.sid, 'm:1');
  assert.deepEqual(next.layers.map((l) => l.sid), ['e:2']);
});

test('a mood lists its sounds by name, not its music, and marks what plays now', async () => {
  const { moodParts } = await import('../scripts/syrinscape-catalog.js');
  const known = new Map([['e:1', { kind: 'ambience', name: 'Rain' }], ['e:2', { kind: 'music', name: 'Theme' }], ['e:3', { kind: 'sfx', name: 'Thunder' }]]);
  const parts = moodParts(['e:1', 'e:2', 'e:3', 'e:4'], known, new Map([['e:4', 'Birds']]), new Set(['e:1', 'e:4']));
  assert.deepEqual(parts, [
    { sid: 'e:4', name: 'Birds', playing: true },
    { sid: 'e:1', name: 'Rain', playing: true },
    { sid: 'e:3', name: 'Thunder', playing: false },
  ]);
});

test('a mood sound stops at 0 and plays again above it', async () => {
  const { partAction } = await import('../scripts/syrinscape-catalog.js');
  assert.equal(partAction(0, false), 'stop');
  assert.equal(partAction(0, true), null);
  assert.equal(partAction(0.4, true), 'play');
  assert.equal(partAction(0.4, false), 'volume');
});

test('a mood\'s sounds are remembered per mood, newest first, a few moods kept', async () => {
  const { rememberMoodParts } = await import('../scripts/syrinscape-catalog.js');
  let store = rememberMoodParts({}, 'm:1', { seen: ['e:1', 'e:2'], stopped: new Set(['e:2']) });
  assert.deepEqual(store, { 'm:1': { seen: ['e:1', 'e:2'], stopped: ['e:2'] } });
  store = rememberMoodParts(store, 'm:2', { seen: ['e:3'], stopped: [] });
  store = rememberMoodParts(store, 'm:1', { seen: ['e:1', 'e:2', 'e:4'], stopped: [] });
  assert.deepEqual(Object.keys(store), ['m:1', 'm:2']);
  assert.deepEqual(store['m:1'].seen, ['e:1', 'e:2', 'e:4']);
  assert.equal(Object.keys(rememberMoodParts(store, 'm:3', { seen: [], stopped: [] }, 2)).length, 2);
});

test('a sample ring runs from the sample start to the next one, then stops', async () => {
  const { ringState } = await import('../scripts/syrinscape-catalog.js');
  assert.deepEqual(ringState({ at: 1000, next: 4000 }, 2500), { total: 4000, elapsed: 1500 });
  assert.equal(ringState({ at: 1000, next: 4000 }, 5000), null);
  assert.equal(ringState(undefined, 0), null);
  assert.equal(ringState({ at: 0, next: 0 }, 0), null);
});
