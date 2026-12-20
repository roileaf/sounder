import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entryFor, entryInfo, indexManifest, isIvanPath, slugify } from '../scripts/ivan-duch.js';

const tracks = [
  { slug: 'into-the-nebulae', moods: ['mysterious', 'tense'], locations: ['outer space'], actions: ['travel'], themes: ['sci-fi'] },
  { slug: 'into-the-nebulae-mood', moods: ['peaceful'], locations: [], actions: [], themes: ['sci-fi'] },
  { slug: 'lorims-hill', moods: ['peaceful'], locations: ['village'], actions: ['downtime'], factions: ['halflings'], genres: ['orchestral'] },
  { slug: 'battle-ambience', moods: ['tense'], locations: ['desert', 'forest', 'mountains', 'castle'], actions: ['combat'] },
];
const index = indexManifest(tracks);
const at = (file) => entryFor(index, `modules/ivan-duch-exclusive-pack/audio/${file}`);

test('pack files find their entry by slug, cut suffix or title-style name', () => {
  assert.equal(isIvanPath('modules/ivan-duch-exclusive-pack/audio/x.ogg'), true);
  assert.equal(isIvanPath('modules/other/audio/x.ogg'), false);
  assert.equal(slugify("Lorim's Hill - Loop"), 'lorims-hill-loop');
  assert.ok(at('lorims-hill.ogg'));
  assert.deepEqual(at('into-the-nebulae-mood-loop.ogg'), entryInfo(tracks[1]), 'the longest slug wins');
  assert.deepEqual(at("Lorim's%20Hill%20-%20Loop.ogg"), entryInfo(tracks[2]));
  assert.equal(at('unknown-track.ogg'), null);
});

test("the composer's tags become Sounder tags, search words and a genre", () => {
  const hill = entryInfo(tracks[2]);
  assert.ok(hill.tags.includes('calm') && hill.tags.includes('village'));
  assert.match(hill.search, /halflings/);
  assert.match(hill.search, /orchestral/);
  assert.equal(hill.genre, null);
  assert.equal(entryInfo(tracks[0]).genre, 'scifi');
});

test('a long list of places is too broad to tag', () => {
  const info = entryInfo(tracks[3]);
  assert.ok(info.tags.includes('combat'));
  assert.ok(!info.tags.includes('desert') && !info.tags.includes('forest'));
  assert.match(info.search, /desert/, 'still searchable');
});
