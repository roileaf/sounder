import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexEntries, isTrpgPath, tagWords, trpgKey, wordsFor } from '../scripts/trpg-music.js';

test('titles and file names compare as letters and digits', () => {
  assert.equal(trpgKey("Oracle's Curse - Peaceful Drones"), 'oraclescursepeacefuldrones');
  assert.equal(trpgKey('AbovetheRuins'), 'abovetheruins');
});

test('only the packs\' own files count', () => {
  assert.ok(isTrpgPath('modules/tabletop-rpg-music/music/AbovetheRuins.mp3'));
  assert.ok(isTrpgPath('modules/tabletop-rpg-music-patreon/standardtracks/X.ogg'));
  assert.ok(isTrpgPath('https://cdn.tabletoprpgmusic.com/music/standardtracks/OraclesCurse.ogg'));
  assert.ok(!isTrpgPath('modules/ivan-duch-exclusive-pack/Tavern.ogg'));
  assert.ok(!isTrpgPath('music/tabletop-rpg-music/x.ogg'));
});

test('tags come grouped, listed or alone', () => {
  assert.deepEqual(tagWords({ Scene: ['tavern', 'town'], Mood: ['festive'] }), ['tavern', 'town', 'festive']);
  assert.deepEqual(tagWords(['dark', 'creepy']), ['dark', 'creepy']);
  assert.deepEqual(tagWords('epic'), ['epic']);
  assert.deepEqual(tagWords(null), []);
});

test('a pack file finds its entry by file name, loop name or sound name', () => {
  const index = indexEntries([
    { title: "Oracle's Curse", trackType: 'standard', tags: { Scene: ['temple'], Mood: ['dark'] } },
    { title: 'A Day of Mirth', tags: { Scene: ['tavern'], Mood: ['festive'] }, file: 'music/ADayofMirth.mp3' },
    { title: 'No Tags' },
  ]);
  assert.deepEqual(wordsFor(index, 'https://cdn.tabletoprpgmusic.com/music/standardtracks/OraclesCurse.ogg', 'x'), ['temple', 'dark']);
  assert.deepEqual(wordsFor(index, 'modules/tabletop-rpg-music-patreon/loops/OraclesCurseLoop.ogg', 'x'), ['temple', 'dark']);
  assert.deepEqual(wordsFor(index, 'modules/tabletop-rpg-music/music/Track7.mp3', 'A Day of Mirth'), ['tavern', 'festive']);
  assert.deepEqual(wordsFor(index, 'modules/other/OraclesCurse.ogg', "Oracle's Curse"), [], 'not a pack file');
  assert.deepEqual(wordsFor(index, 'modules/tabletop-rpg-music/music/NoTags.mp3', 'No Tags'), []);
});

test('the composer\'s mood and scene words become Sounder tags', async () => {
  const { tagsFromWords } = await import('../scripts/trpg-music.js');
  const tags = (w) => tagsFromWords([w]);
  assert.ok(tags('creepy').includes('dark'));
  assert.ok(tags('haunting').includes('dark'));
  assert.ok(tags('festive').includes('festive'));
  assert.ok(tags('fun').includes('festive'));
  assert.ok(tags('ethereal').includes('mystery'));
  assert.ok(tags('underwater').includes('water'));
  assert.ok(tags('voyage').includes('travel'));
  assert.ok(tags('skirmish').includes('combat'));
  assert.ok(tags('suspense').includes('tension'));
  assert.ok(tags('tavern').includes('tavern'));
  assert.ok(tags('mystical').includes('mystery'));
  assert.ok(tags('sombre').includes('sad'));
  assert.ok(tags('sacred').includes('temple'));
  assert.ok(tags('epic').includes('heroic') && !tags('epic').includes('boss'));
  assert.ok(tags('boss').includes('boss'));
});

test('titles are found by file name for files listed from a folder', async () => {
  const { indexTitles } = await import('../scripts/trpg-music.js');
  const titles = indexTitles([{ title: 'Above the Ruins', file: 'AbovetheRuins.mp3' }, { title: "Oracle's Curse" }]);
  assert.equal(titles.get('abovetheruins'), 'Above the Ruins');
  assert.equal(titles.get('oraclescurse'), "Oracle's Curse");
});
