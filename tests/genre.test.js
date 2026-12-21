import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextTags, genreFits, rank } from '../scripts/director.js';
import { genreOf, systemGenre } from '../scripts/tagger.js';
import { genresFromWords } from '../scripts/trpg-music.js';

test('genreOf reads the genre from names and paths', () => {
  assert.equal(genreOf('Starship Bridge Hum'), 'scifi');
  assert.equal(genreOf('modules/sci-fi-ambience/audio/hangar.ogg'), 'scifi');
  assert.equal(genreOf('CyberpunkStreets'), 'scifi');
  assert.equal(genreOf('Police Sirens at Night'), 'modern');
  assert.equal(genreOf('quietOfficeLoop', "Siren's Lullaby", 'Elevator_Loop'), null, 'Pathfinder has offices and sirens');
  assert.equal(genreOf('Dragon Lair'), 'fantasy');
  assert.equal(genreOf('Forest Rain'), null, 'no genre words');
  assert.equal(genreOf('Mystery Waltz', 'Image of a car'.replace('car', 'cart')), null, 'whole words only');
  assert.equal(genreOf('Dragon vs Robot'), null, 'torn between two');
  assert.equal(genreOf('River Kingdoms'), null);
});

test('systemGenre guesses from the game system', () => {
  assert.equal(systemGenre('pf2e'), 'fantasy');
  assert.equal(systemGenre('sfrpg'), 'scifi');
  assert.equal(systemGenre('coc7'), 'modern');
  assert.equal(systemGenre('swade'), null, 'generic systems make no guess');
  assert.equal(systemGenre(undefined), null);
});

test('the director keeps to the game genre and lets unmarked tracks in', () => {
  const items = [
    { uuid: 'ship', kind: 'music', tags: ['combat'], genre: 'scifi' },
    { uuid: 'plain', kind: 'music', tags: ['combat'], genre: null },
    { uuid: 'elf', kind: 'music', tags: ['combat'], genre: 'fantasy' },
  ];
  const ids = (ctx) => rank(items, ctx, { kind: 'music' }).map((r) => r.item.uuid).sort();
  assert.deepEqual(ids(contextTags({ inCombat: true, genre: 'fantasy' })), ['elf', 'plain']);
  assert.deepEqual(ids(contextTags({ inCombat: true, genre: 'scifi' })), ['plain', 'ship']);
  assert.deepEqual(ids(contextTags({ inCombat: true })), ['elf', 'plain', 'ship'], 'off lets every genre in');
  assert.equal(genreFits({ genre: 'scifi' }, null), true);
});

test('a track made for several genres fits each of them', () => {
  assert.deepEqual(genresFromWords(['Fantasy', 'cyberpunk', 'science fiction', 'orchestral']), ['fantasy', 'scifi']);
  assert.equal(genresFromWords(['steampunk', 'hybrid']), null);
  const item = { kind: 'music', genre: ['fantasy', 'scifi'] };
  assert.equal(genreFits(item, contextTags({ genre: 'fantasy' })), true);
  assert.equal(genreFits(item, contextTags({ genre: 'modern' })), false);
});

test('sound effects fit any genre', () => {
  const ctx = contextTags({ genre: 'fantasy' });
  assert.equal(genreFits({ kind: 'sfx', genre: 'modern' }, ctx), true);
  assert.equal(genreFits({ kind: 'ambience', genre: 'scifi' }, ctx), false);
  assert.equal(genreOf('Riser Space Oddity'), null, 'space alone is not sci-fi');
  assert.equal(genreOf('Deep Space Ambience'), 'scifi');
});
