import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextTags, filterItems, rank, recordPlay, scoreItem, suggestMix, topTags } from '../scripts/director.js';
import { classifyKind, heardKind, tagText } from '../scripts/tagger.js';

const tags = (...t) => [...tagText(...t)].sort();

test('tagText finds places, weather and moods from names and paths', () => {
  assert.deepEqual(tags('Cave With Dripping Water'), ['cave', 'water']);
  assert.deepEqual(tags('audio-music/loops/combat/the-shrike-hills.ogg'), ['combat', 'hills']);
  assert.deepEqual(tags('Abandoned-Shack-(with-fireplace)'), ['fire', 'interior', 'ruins']);
  assert.ok(tagText('Swamp Village').has('swamp'));
  assert.ok(tagText('Narlmarches').has('forest'), 'campaign regions map to terrain');
  assert.ok(tagText('caves').has('cave'), 'plurals');
  assert.ok(tagText('NightForest').has('night'), 'camelCase is split');
});

test('tagText avoids short-word false positives', () => {
  assert.equal(tagText('Restov').has('calm'), false, '"rest" must not match Restov');
  assert.equal(tagText('pathfinder').has('travel'), false);
  assert.equal(tagText('falsehood').size, 0);
  assert.equal(tagText('assets/kingmaker/images/battlemaps/map_0_14.webp').has('combat'), false, 'battle maps are not battles');
  assert.equal(tagText('Bugbear morningstar hit').has('day'), false, 'a morningstar is a weapon');
  assert.equal(tagText('Morning star Boggard battle').has('day'), false);
  assert.equal(tagText('Good morning, Restov').has('day'), true);
});

test('rank keeps one copy of a file that sits in several playlists', () => {
  const dupes = [
    { uuid: 'x1', name: 'Rain', kind: 'ambience', tags: ['rain'], path: 'a/rain.ogg' },
    { uuid: 'x2', name: 'Rain', kind: 'ambience', tags: ['rain'], path: 'a/rain.ogg' },
    { uuid: 'x3', name: 'Storm', kind: 'ambience', tags: ['rain'], path: 'a/storm.ogg' },
  ];
  const ranked = rank(dupes, contextTags({ weather: 'rain' }), { kind: 'ambience' });
  assert.deepEqual(ranked.map((r) => r.item.path), ['a/rain.ogg', 'a/storm.ogg']);
});

test('a track called music by default goes by what was heard', () => {
  const market = { kind: 'music', path: 'modules/ivan-duch-exclusive-pack/audio/market.ogg' };
  assert.equal(heardKind(market, { duration: 343, noise: true }), 'ambience');
  assert.equal(heardKind(market, { duration: 343, noise: false }), 'music');
  assert.equal(heardKind(market, { duration: null, noise: false }), 'music', 'not heard yet');
  assert.equal(heardKind({ ...market, path: 'x/swoosh.ogg' }, { duration: 1, noise: false }), 'sfx');
  assert.equal(heardKind({ ...market, path: 'x/music/ballad.ogg' }, { duration: 279, noise: true }), 'music', 'its folder says music');
  assert.equal(heardKind({ ...market, kind: 'sting' }, { duration: 3, noise: true }), 'sting');
  assert.equal(classifyKind({ path: 'x/audio/ambiance-calm-forest.ogg', channel: 'music' }), 'ambience');
});

test('classifyKind prefers path cues over the playlist channel', () => {
  assert.equal(classifyKind({ path: 'modules/ambiences-vol-2-michael-ghelfi/shortloops/Shack.ogg', channel: 'music' }), 'ambience');
  assert.equal(classifyKind({ path: 'modules/pf2e-kingmaker/assets/audio-music/loops/combat/x.ogg', channel: 'environment' }), 'music');
  assert.equal(classifyKind({ path: 'modules/pf2e-kingmaker/assets/audio-sfx/door.ogg', channel: 'music' }), 'sfx');
  assert.equal(classifyKind({ path: 'modules/pf2e-kingmaker/assets/audio-music/stings/doom.ogg' }), 'sting');
  assert.equal(classifyKind({ path: 'modules/pf2e-kingmaker/assets/audio-ambient/rural/wind.ogg' }), 'ambience');
  assert.equal(classifyKind({ path: 'worlds/x/a.ogg', channel: 'environment', repeat: true }), 'ambience');
  assert.equal(classifyKind({ path: 'worlds/x/a.ogg', channel: 'environment', repeat: false }), 'sfx');
  assert.equal(classifyKind({ path: 'worlds/x/a.ogg', soundboard: true }), 'sfx');
  assert.equal(classifyKind({ path: 'worlds/x/a.ogg', channel: 'music' }), 'music');
});

const lib = [
  { uuid: 'm-forest', name: 'Forest Theme', kind: 'music', tags: ['forest', 'calm'], playlistId: 'p1' },
  { uuid: 'm-fight', name: 'Forest Battle', kind: 'music', tags: ['forest', 'combat'], playlistId: 'p1' },
  { uuid: 'm-city', name: 'City Theme', kind: 'music', tags: ['city'], playlistId: 'p2' },
  { uuid: 'a-forest', name: 'Forest Day', kind: 'ambience', tags: ['forest', 'day'], playlistId: 'p3' },
  { uuid: 'a-forest2', name: 'Forest Birds', kind: 'ambience', tags: ['forest', 'day'], playlistId: 'p3' },
  { uuid: 'a-rain', name: 'Rain', kind: 'ambience', tags: ['rain'], playlistId: 'p3' },
  { uuid: 'a-night', name: 'Night Forest', kind: 'ambience', tags: ['forest', 'night'], playlistId: 'p3' },
  { uuid: 's-door', name: 'Door', kind: 'sfx', tags: ['interior'], playlistId: 'p4' },
].map((i) => ({ ...i, search: `${i.name} ${i.tags.join(' ')} ${i.kind}`.toLowerCase() }));

test('contextTags weighs scene name, darkness, weather and combat', () => {
  const ctx = contextTags({ sceneName: 'Forest - 1A', darkness: 0.8, weather: 'rain', inCombat: false });
  assert.equal(ctx.tags.get('forest'), 2);
  assert.equal(ctx.tags.get('night'), 1.5);
  assert.equal(ctx.tags.get('rain'), 1.5);
  assert.equal(ctx.combat, false);
  assert.equal(contextTags({ sceneName: 'Forest', inCombat: true }).tags.get('combat'), 4);
  assert.equal(contextTags({ sceneName: 'Deep Cave', darkness: 0 }).tags.has('day'), false, 'no daylight underground');
});

test('combat music only ranks high in combat, and calm music drops during combat', () => {
  const calm = contextTags({ sceneName: 'Forest Path' });
  const fight = contextTags({ sceneName: 'Forest Path', inCombat: true });
  assert.equal(rank(lib, calm, { kind: 'music' })[0].item.uuid, 'm-forest');
  assert.equal(rank(lib, fight, { kind: 'music' })[0].item.uuid, 'm-fight');
});

test('history and the scene playlist boost items', () => {
  const ctx = contextTags({ sceneName: 'Somewhere', playlistId: 'p2' });
  assert.equal(scoreItem(lib[2], ctx), 2);
  assert.ok(scoreItem(lib[0], ctx, 3) > scoreItem(lib[0], ctx, 0));
  assert.equal(rank(lib, ctx, { kind: 'music', history: { 'm-forest': 4 } })[0].item.uuid, 'm-forest');
});

test('suggestMix layers complementary ambience, not duplicates', () => {
  const ctx = contextTags({ sceneName: 'Forest', weather: 'rain', darkness: 0 });
  const mix = suggestMix(lib, ctx);
  assert.equal(mix.music.item.uuid, 'm-forest');
  const ids = mix.ambience.map((a) => a.item.uuid);
  assert.equal(ids.length, 2);
  assert.ok(ids.includes('a-rain'), 'rain adds something new');
  assert.equal(ids.filter((id) => id.startsWith('a-forest')).length, 1, 'only one plain forest layer');
});

test('suggestMix returns nothing when nothing fits', () => {
  const mix = suggestMix(lib, contextTags({ sceneName: 'Hex 0.18' }));
  assert.equal(mix.music, null);
  assert.deepEqual(mix.ambience, []);
});

test('filterItems combines text, kind and tags', () => {
  assert.deepEqual(filterItems(lib, { query: 'forest', kind: 'ambience' }).map((i) => i.uuid), ['a-forest', 'a-forest2', 'a-night']);
  assert.deepEqual(filterItems(lib, { tags: ['forest', 'night'] }).map((i) => i.uuid), ['a-night']);
  assert.equal(filterItems(lib, {}).length, lib.length);
});

test('topTags counts tags', () => {
  assert.deepEqual(topTags(lib, 2), [
    { tag: 'forest', count: 5 },
    { tag: 'day', count: 2 },
  ]);
});

test('recordPlay counts per scene and stays bounded', () => {
  let h = {};
  h = recordPlay(h, 's1', 'a');
  h = recordPlay(h, 's1', 'a');
  h = recordPlay(h, 's1', 'b');
  assert.deepEqual(h, { s1: { a: 2, b: 1 } });
  for (let i = 0; i < 50; i++) h = recordPlay(h, 's2', `t${i}`, 10);
  assert.equal(Object.keys(h.s2).length, 10);
});

test('ties put your own playlists before Syrinscape and ignore leading quotes', async () => {
  const { compareRanked, filterItems } = await import('../scripts/director.js');
  const rows = [
    { item: { name: '"A healer"', source: 'syrinscape' }, score: 0 },
    { item: { name: 'Thunder', source: undefined }, score: 0 },
    { item: { name: 'Bell', source: undefined }, score: 0 },
    { item: { name: 'Wolf howl', source: 'syrinscape' }, score: 2 },
  ];
  assert.deepEqual([...rows].sort(compareRanked).map((r) => r.item.name), ['Wolf howl', 'Bell', 'Thunder', '"A healer"']);
  const items = rows.map((r) => ({ ...r.item, kind: 'sfx', tags: [], search: r.item.name.toLowerCase() }));
  assert.deepEqual(filterItems(items, { source: 'playlist' }).map((i) => i.name), ['Thunder', 'Bell']);
  assert.equal(filterItems(items, { source: 'syrinscape', kinds: ['sfx'] }).length, 2);
});

test('explainMatch lists matched tags by weight and judges strength', async () => {
  const { explainMatch, hasStrongContext } = await import('../scripts/director.js');
  const ctx = contextTags({ sceneName: 'Swamp', darkness: 0 });
  const swamp = explainMatch({ tags: ['day', 'swamp', 'bird'], playlistId: null }, ctx, 0);
  assert.deepEqual(swamp.tags, ['swamp', 'day']);
  assert.equal(swamp.strong, true);
  const day = explainMatch({ tags: ['day'], playlistId: null }, ctx, 3);
  assert.equal(day.strong, false);
  assert.equal(day.learned, true);
  assert.equal(hasStrongContext(contextTags({ darkness: 0 })), false);
  assert.equal(hasStrongContext(ctx), true);
});

test('title-like folders add places but not moods; label folders add everything', async () => {
  const { isLabelName, tagTrack } = await import('../scripts/tagger.js');
  assert.equal(isLabelName('8. War of the River Kings'), false);
  assert.equal(isLabelName('Combat Music'), true);
  assert.equal(isLabelName('Boss Fights'), true);
  const chapter = tagTrack({ own: ['Pitax', 'Boasting'], folders: ['8. War of the River Kings', 'The Battle for Tatzlford'] });
  assert.deepEqual([...chapter].sort(), ['city']);
  const labelled = tagTrack({ own: ['Track 01'], folders: ['Combat', 'Kingmaker'] });
  assert.ok(labelled.has('combat'));
  assert.equal(isLabelName('The Battle for Tatzlford'), false);
  assert.equal(isLabelName('Seeds of Ruin'), false);
  assert.ok(tagTrack({ own: ['Theme'], folders: ['Swamp Ambience'] }).has('swamp'));
  assert.ok(tagTrack({ own: ['Armag\'s Tomb Combat'] }).has('combat'), 'own names always count');
});

test('broad keywords no longer misfire', async () => {
  const { tagText } = await import('../scripts/tagger.js');
  assert.ok(!tagText('Red Dragon Roost').has('boss'));
  assert.ok(!tagText('Final Approach').has('boss'));
  assert.ok(!tagText('Forest Path').has('travel'));
  assert.ok(tagText('Grand Finale').has('boss'));
});

test('hand-picked tags replace the automatic ones', async () => {
  const { withTagOverride } = await import('../scripts/tagger.js');
  const item = { uuid: 'u1', tags: ['combat'], search: 'x combat' };
  assert.equal(withTagOverride(item, {}), item);
  const edited = withTagOverride(item, { u1: ['tavern', 'calm'] });
  assert.deepEqual(edited.tags, ['tavern', 'calm']);
  assert.deepEqual(edited.autoTags, ['combat']);
  assert.equal(edited.customTags, true);
  assert.ok(edited.search.includes('tavern'));
});

test('combat picks spread across playlists and rotate', async () => {
  const { spreadPicks, nextPick } = await import('../scripts/director.js');
  const r = (name, playlistName, score) => ({ item: { uuid: name, name, playlistName }, score });
  const ranked = [r('a1', 'Combat', 9), r('a2', 'Combat', 8), r('a3', 'Combat', 7), r('b1', 'Boss', 6), r('a4', 'Combat', 5), r('c1', 'Kingmaker', 4)];
  const names = spreadPicks(ranked, { limit: 4 }).map((p) => p.item.name);
  assert.deepEqual(names, ['a1', 'a2', 'b1', 'c1']);
  // Fewer sources than places: the rest fill in ranked order.
  assert.deepEqual(spreadPicks(ranked, { limit: 6 }).map((p) => p.item.name), ['a1', 'a2', 'a3', 'b1', 'a4', 'c1']);
  const picks = spreadPicks(ranked, { limit: 4 });
  assert.equal(nextPick(picks, []).item.name, 'a1');
  assert.equal(nextPick(picks, ['a1']).item.name, 'a2');
  assert.equal(nextPick(picks, ['a1', 'a2', 'b1', 'c1']).item.name, 'c1', 'all heard: the one heard longest ago');
  assert.equal(nextPick([], ['x']), null);
});

test('Hebrew scene names are tagged, with attached prefixes', () => {
  assert.ok(tagText('Hex 10.20 — מנהרת העין').has('cave'));
  assert.ok(tagText('הקס 10.20 — חורבות בשקיעה').has('ruins'));
  assert.ok(tagText('במערה האפלה').has('cave'));
  assert.ok(tagText('ויער').has('forest'));
  // Not a word in the list, even if it starts like one.
  assert.equal(tagText('מערבון').size, 0);
});

test('time of day alone suggests no ambience', () => {
  const items = [
    { uuid: 'ship', name: 'Idle Ship Deck At Night', kind: 'ambience', tags: ['water', 'night', 'city'] },
    { uuid: 'cave', name: 'Dripping Cave', kind: 'ambience', tags: ['cave'] },
  ];
  const nightOnly = contextTags({ sceneName: 'מקום', darkness: 0.8 });
  assert.equal(suggestMix(items, nightOnly).ambience.length, 0);
  const tunnel = contextTags({ sceneName: 'Hex 10.20 — מנהרת העין', darkness: 0.8 });
  assert.deepEqual(suggestMix(items, tunnel).ambience.map((r) => r.item.uuid), ['cave']);
});

test('a track in key with what is playing wins a tie', async () => {
  const { scoreItem } = await import('../scripts/director.js');
  const context = { tags: new Map([['forest', 2]]), combat: false, key: 0 };
  const inKey = { kind: 'music', tags: ['forest'], key: 9 + 12 }; // A minor, relative of C
  const offKey = { kind: 'music', tags: ['forest'], key: 6 };
  const unknown = { kind: 'music', tags: ['forest'], key: -1 };
  assert.ok(scoreItem(inKey, context) > scoreItem(offKey, context));
  assert.equal(scoreItem(offKey, context), scoreItem(unknown, context));
  // Key never outweighs fitting the scene.
  assert.ok(scoreItem({ kind: 'music', tags: ['city'], key: 0 }, context) < scoreItem(offKey, context));
});

test('fight music played in a scene is not suggested there once the fight is over', async () => {
  const { explainMatch } = await import('../scripts/director.js');
  const fight = { uuid: 'f', name: 'Battle', kind: 'music', tags: ['combat', 'day'] };
  const calm = { uuid: 'c', name: 'Morning', kind: 'music', tags: ['day'] };
  const day = { tags: new Map([['day', 1]]), combat: false };
  const war = { tags: new Map([['day', 1], ['combat', 4]]), combat: true };
  assert.equal(scoreItem(fight, day, 10), scoreItem(fight, day, 0), 'fight plays do not count outside a fight');
  assert.ok(rank([fight, calm], day, { kind: 'music', history: { f: 10 } }).every((r) => r.item.uuid !== 'f'));
  assert.equal(explainMatch(fight, day, 10).learned, false);
  assert.ok(scoreItem(fight, war, 3) > scoreItem(fight, war, 0), 'in a fight they still count');
  assert.equal(scoreItem(calm, war, 10), scoreItem(calm, war, 0));
  assert.ok(scoreItem(calm, day, 3) > scoreItem(calm, day, 0));
});

test('after a director track, the next best fit plays: not the same file, not Syrinscape, not heard lately', async () => {
  const { continuePick } = await import('../scripts/director.js');
  const r = (uuid, path, source = 'playlist') => ({ item: { uuid, path, source } });
  const ranked = [r('a', 'a.ogg'), r('a2', 'a.ogg'), r('s', null, 'syrinscape'), r('b', 'b.ogg'), r('c', 'c.ogg')];
  assert.equal(continuePick(ranked, { uuid: 'a', path: 'a.ogg' }).item.uuid, 'b');
  assert.equal(continuePick(ranked, { uuid: 'a', path: 'a.ogg' }, ['b']).item.uuid, 'c');
  assert.equal(continuePick(ranked, { uuid: 'a', path: 'a.ogg' }, ['b', 'c']).item.uuid, 'c', 'all heard lately: the one heard longest ago');
  assert.equal(continuePick([r('a', 'a.ogg')], { uuid: 'a', path: 'a.ogg' }), null);
});

test('sources: own playlists, services, then each module A-Z', async () => {
  const { itemSource, sourceOptions, filterItems } = await import('../scripts/director.js');
  const items = [
    { name: 'a', kind: 'music', tags: [], search: 'a' },
    { name: 'b', kind: 'music', tags: [], search: 'b', source: 'compendium', origin: 'Tavern Music' },
    { name: 'c', kind: 'music', tags: [], search: 'c', source: 'folder', origin: 'Baileywiki Maps Towns' },
    { name: 'd', kind: 'music', tags: [], search: 'd', source: 'compendium', origin: 'Tavern Music' },
    { name: 'e', kind: 'music', tags: [], search: 'e', source: 'syrinscape' },
    { name: 'f', kind: 'sfx', tags: [], search: 'f', source: 'mgs' },
    { name: 'g', kind: 'sfx', tags: [], search: 'g', source: 'folder' },
  ];
  assert.equal(itemSource(items[1]), 'from:Tavern Music');
  assert.equal(itemSource(items[6]), 'folder');
  assert.deepEqual(
    sourceOptions(items).map((o) => [o.id, o.count]),
    [['playlist', 1], ['syrinscape', 1], ['mgs', 1], ['from:Baileywiki Maps Towns', 1], ['folder', 1], ['from:Tavern Music', 2]],
  );
  assert.deepEqual(filterItems(items, { source: 'from:Tavern Music' }).map((i) => i.name), ['b', 'd']);
  assert.deepEqual(filterItems(items, { source: 'playlist' }).map((i) => i.name), ['a']);
});

test('a track imported from a module counts under both your playlists and the module', async () => {
  const { sourceOptions, filterItems } = await import('../scripts/director.js');
  const items = [
    { name: 'mine', kind: 'ambience', tags: [], search: 'mine', module: 'Ambiences Vol. 1' },
    { name: 'pack', kind: 'ambience', tags: [], search: 'pack', source: 'compendium', origin: 'Ambiences Vol. 1', module: 'Ambiences Vol. 1' },
    { name: 'own', kind: 'music', tags: [], search: 'own' },
  ];
  assert.deepEqual(sourceOptions(items).map((o) => [o.id, o.count]), [['playlist', 2], ['from:Ambiences Vol. 1', 2]]);
  assert.deepEqual(filterItems(items, { source: 'from:Ambiences Vol. 1' }).map((i) => i.name), ['mine', 'pack']);
  assert.deepEqual(filterItems(items, { source: 'playlist' }).map((i) => i.name), ['mine', 'own']);
});

test('several sources: a sound from any of them', async () => {
  const { filterItems } = await import('../scripts/director.js');
  const items = [
    { name: 'a', kind: 'music', tags: [], search: 'a' },
    { name: 'b', kind: 'music', tags: [], search: 'b', source: 'syrinscape' },
    { name: 'c', kind: 'music', tags: [], search: 'c', source: 'compendium', origin: 'Tavern Music' },
  ];
  assert.deepEqual(filterItems(items, { source: ['syrinscape', 'from:Tavern Music'] }).map((i) => i.name), ['b', 'c']);
  assert.deepEqual(filterItems(items, { source: [] }).map((i) => i.name), ['a', 'b', 'c']);
});

test('chants are temple music, gardens are calm', async () => {
  const { tagTrack } = await import('../scripts/tagger.js');
  assert.ok(tagTrack({ own: ['Nihon Buddhist Chant 01'] }).has('temple'));
  assert.ok(tagTrack({ own: ['Nihon Kyoto Garden 01'] }).has('calm'));
});

test('suggestMix steps through other mixes, then wraps around', () => {
  const ctx = contextTags({ sceneName: 'Forest', weather: 'rain', darkness: 0 });
  const first = suggestMix(lib, ctx);
  const second = suggestMix(lib, ctx, { variant: 1 });
  assert.ok(first.variants > 1);
  const pickOf = (m) => [m.music?.item.uuid, ...m.ambience.map((a) => a.item.uuid)].join();
  assert.notEqual(pickOf(second), pickOf(first), 'the next suggestion differs');
  assert.equal(pickOf(suggestMix(lib, ctx, { variant: first.variants * 60 })), pickOf(first), 'wraps back to the best');
  assert.ok(!second.musicAlternatives.some((a) => a.item.uuid === second.music?.item.uuid), 'alternatives never repeat the pick');
});

test('voices are not suggested as ambience layers outside a temple', () => {
  const items = [
    { uuid: 'chant', name: '"Lorghoth the decayer" chant', kind: 'ambience', tags: ['forest', 'temple', 'dark'], source: 'syrinscape' },
    { uuid: 'monks', name: 'Monks Chanting', kind: 'ambience', tags: ['forest', 'temple'] },
    { uuid: 'birds', name: 'Forest Birds', kind: 'ambience', tags: ['forest'] },
  ];
  const forest = contextTags({ sceneName: 'Dark Forest' });
  assert.deepEqual(suggestMix(items, forest).ambience.map((r) => r.item.uuid), ['birds']);
  const temple = contextTags({ sceneName: 'Forest Temple' });
  const ids = suggestMix(items, temple).ambience.map((r) => r.item.uuid);
  assert.ok(ids.includes('monks'), 'monks chanting fits a temple');
  assert.ok(!ids.includes('chant'), 'one character\'s quoted line never does');
});

test('ties go to your own sounds, and quote marks do not jump the queue', () => {
  const ctx = contextTags({ sceneName: 'Forest' });
  const items = [
    { uuid: 'syr', name: '"Aa" wind', kind: 'ambience', tags: ['forest'], source: 'syrinscape' },
    { uuid: 'own', name: 'Zz Forest', kind: 'ambience', tags: ['forest'] },
  ];
  assert.equal(rank(items, ctx, { kind: 'ambience' })[0].item.uuid, 'own');
});

test('music alternatives list each name once', () => {
  const ctx = contextTags({ sceneName: 'Night Mystery' });
  const items = [
    { uuid: 'a', name: 'At Night', path: 'a.ogg', kind: 'music', tags: ['night', 'mystery'] },
    { uuid: 'b', name: 'At Night (Modern Nights)', path: 'b.ogg', kind: 'music', tags: ['night', 'mystery'] },
    { uuid: 'c', name: 'At Night (Modern Nights)', path: 'c.ogg', kind: 'music', tags: ['night', 'mystery'] },
    { uuid: 'd', name: 'at night', path: 'd.ogg', kind: 'music', tags: ['night', 'mystery'] },
    { uuid: 'e', name: 'Dark West', path: 'e.ogg', kind: 'music', tags: ['night'] },
  ];
  const mix = suggestMix(items, ctx);
  const names = [mix.music.item.name, ...mix.musicAlternatives.map((r) => r.item.name)].map((n) => n.toLowerCase());
  assert.equal(new Set(names).size, names.length, names.join(', '));
  assert.equal(mix.musicAlternatives.length, 2);
});

test('suggestMix can leave out music that is already playing', () => {
  const ctx = contextTags({ sceneName: 'Ambush', inCombat: true });
  const items = [
    { uuid: 'f1', name: 'Battle One', path: 'f1.ogg', kind: 'music', tags: ['combat'] },
    { uuid: 'f2', name: 'Battle Two', path: 'f2.ogg', kind: 'music', tags: ['combat'] },
  ];
  assert.equal(suggestMix(items, ctx).music.item.uuid, 'f1');
  assert.equal(suggestMix(items, ctx, { skipMusic: ['f1'] }).music.item.uuid, 'f2', 'offers another fight track');
  assert.equal(suggestMix(items, ctx, { skipMusic: ['f1', 'f2'] }).music, null);
});

test('suggestMix offers music heard lately only after the rest, the longest ago first', () => {
  const track = (uuid, extra = 0) => ({ uuid, path: `${uuid}.ogg`, name: uuid, kind: 'music', tags: extra ? ['forest', 'night'] : ['forest'], playlistName: uuid });
  const items = [track('best', 1), track('good', 1), track('fine')];
  const ctx = contextTags({ sceneName: 'Forest at Night' });
  const offered = (options) => suggestMix(items, ctx, options).music?.item.uuid;
  assert.equal(offered({ recentMusic: ['best'] }), 'good');
  assert.equal(offered({ recentMusic: ['best.ogg', 'good'] }), 'fine', 'told by file as well');
  assert.equal(offered({ skipMusic: ['fine'], recentMusic: ['fine', 'best', 'good'] }), 'good', 'all used: the longest ago');
  assert.equal(offered({ skipMusic: ['best.ogg'] }), 'good', 'the same file from another playlist is playing');
});

test('suggestMix keeps fitting ambience that is playing, and steps to other ambience', () => {
  const layer = (uuid) => ({ uuid, path: `${uuid}.ogg`, name: uuid, kind: 'ambience', tags: ['forest'], playlistName: uuid });
  const items = [layer('birds'), layer('leaves'), { uuid: 'm', name: 'm', kind: 'music', tags: ['forest'], playlistName: 'm' }];
  const ctx = contextTags({ sceneName: 'Forest' });
  const mix = (variant, playingAmbience) => suggestMix(items, ctx, { variant, playingAmbience });
  assert.deepEqual([mix(0, ['birds.ogg']).ambience.length, mix(0, ['birds.ogg']).keepAmbience], [0, true]);
  assert.deepEqual(mix(1, ['birds']).ambience.map((r) => r.item.uuid), ['leaves']);
  assert.equal(mix(1, ['birds']).keepAmbience, false);
  assert.equal(mix(2, ['birds']).keepAmbience, true, 'wraps around');
  assert.equal(mix(0, ['a cave drip']).ambience.length, 1, "ambience that doesn't fit the scene is replaced");
  assert.equal(mix(0, ['a cave drip']).keepAmbience, false);
});
