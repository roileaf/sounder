import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disabledPlaylistModules, folderItems, isAudioPath } from '../scripts/folder-sounds.js';

const folder = { path: 'modules/soundfxlibrary', source: 'SoundFx Library' };
const folderOf = () => folder;

test('folder files become library items named by their folder when the file name is a numbered take', () => {
  const [arrow, sword] = folderItems(
    ['modules/soundfxlibrary/Combat/Single/Arrow Fly-By/arrow-fly-by-2.mp3', 'modules/soundfxlibrary/Combat/Loops/Swordfight/swordfight-1.mp3'],
    { folderOf },
  );
  assert.equal(arrow.name, 'Arrow Fly-By 2');
  assert.equal(arrow.kind, 'sfx');
  assert.equal(arrow.uuid, 'file:modules/soundfxlibrary/Combat/Single/Arrow Fly-By/arrow-fly-by-2.mp3');
  assert.equal(arrow.source, 'folder');
  assert.equal(arrow.playlistName, 'SoundFx Library · Combat');
  assert.ok(sword.repeat, 'a Loops folder repeats');
  assert.equal(sword.kind, 'ambience');
});

test('creature-sound folders name the creature', () => {
  const [item] = folderItems(['modules/pf2e-creature-sounds/sounds/EpicStore/Rat_SFX_Pack/Rat/Attack/WAV_Rat__11_.m4a'], {
    folderOf: () => ({ path: 'modules/pf2e-creature-sounds/sounds', source: 'PF2e Creature Sounds' }),
  });
  assert.equal(item.name, 'Rat Attack 11');
  assert.ok(item.search.includes('rat'));
  assert.equal(item.kind, 'sfx');
});

test("Soundbrett's own names and tags win", () => {
  const path = 'sounds/fx/thing.ogg';
  const id = btoa(encodeURIComponent(path)).replace(/=/g, '');
  const [item] = folderItems([path], { folderOf: () => ({ path: 'sounds', source: 'Soundbrett' }), config: { [id]: { name: 'Dragon Roar', tags: ['dragon'], loop: false } } });
  assert.equal(item.name, 'Dragon Roar');
  assert.ok(item.tags.includes('dragon'));
});

test('only audio files count as bare sound paths', () => {
  assert.ok(isAudioPath('modules/x/roar.ogg'));
  assert.ok(!isAudioPath('Actor.abc'));
  assert.ok(!isAudioPath(null));
});

test('creature matching finds folder sounds by the creature in their name', async () => {
  const { creatureWords, suggestCreatureEffects } = await import('../scripts/spot-suggest.js');
  const items = folderItems(
    ['modules/pf2e-creature-sounds/sounds/EpicStore/Rat_SFX_Pack/Rat/Attack/WAV_Rat__11_.m4a', 'modules/pf2e-creature-sounds/sounds/EpicStore/Rat_SFX_Pack/Rat/Attack/WAV_Rat__12_.m4a'],
    { folderOf: () => ({ path: 'modules/pf2e-creature-sounds/sounds', source: 'PF2e Creature Sounds' }) },
  );
  const found = suggestCreatureEffects(items, creatureWords([{ name: 'Giant Rat', traits: ['animal'] }]), { limit: 3, fight: true });
  assert.equal(found.length, 1, 'the takes group into one sound');
  assert.equal(found[0].srcs.length, 2);
});

test('long descriptive take names keep only the creature and what it does', () => {
  const [item] = folderItems(['m/Khron/Treant/Treant Monster Pain 2 Tree Creature Croak Groan Moan Squeal.m4a'], { folderOf: () => ({ path: 'm', source: 'X' }) });
  assert.equal(item.name, 'Treant Pain');
  assert.ok(item.search.includes('croak'), 'the description still searches');
});

test('SamiOli and lettered creature sets name the creature', () => {
  const folderOf = () => ({ path: 'm', source: 'X' });
  const [sami, lettered] = folderItems(['m/SamiOli%20Studios/benkobold/benkobold-attack-1.m4a', 'm/GDM/Kobold B/Attack/Small Monster Voice Effect 32.m4a'], { folderOf });
  assert.equal(sami.name, 'Kobold Attack 1');
  assert.equal(lettered.name, 'Kobold Attack 32');
});

test('dScryb effects are written by name', async () => {
  const { isDscrybSrc, dscrybName } = await import('../scripts/dscryb.js');
  assert.ok(isDscrybSrc('dscryb:Sword Clash'));
  assert.ok(isDscrybSrc('DScryb: Dragon Roar'));
  assert.equal(dscrybName('dscryb: Dragon Roar'), 'Dragon Roar');
  assert.ok(!isDscrybSrc('sounds/dscryb.ogg'));
});

test("dScryb's catalogue becomes library items, only what the account owns", async () => {
  const { dscrybItems } = await import('../scripts/dscryb.js');
  const library = {
    categories: [
      { label: 'Music', tracks: [{ id: 1, name: 'Dragon%E2%80%99s Lair', audio_filename: '501', audio_duration: 180, owned: true, genre: [{ name: 'Fantasy' }], tag: [{ name: 'combat' }] }] },
      { label: 'Ambiences', tracks: [{ id: 2, name: 'Calm Forest', audio_filename: '502', owned: true, playableUrl: 'https://x/502.ogg' }] },
      { label: 'Sound Effects', tracks: [{ id: 3, name: 'Wolf Howl', audio_filename: '503', owned: false }, { id: 4, name: 'Sword Clash', audio_filename: '504', owned: true }] },
      { label: 'Maps', tracks: [{ id: 5, name: 'Keep', audio_filename: '505', owned: true }] },
    ],
  };
  const items = dscrybItems(library);
  assert.deepEqual(items.map((i) => [i.name, i.kind]), [["Dragon’s Lair", 'music'], ['Calm Forest', 'ambience'], ['Sword Clash', 'sfx']]);
  const [music, forest, sword] = items;
  assert.equal(music.path, 'https://corsnomore.azurewebsites.net/audio/501.ogg');
  assert.equal(music.uuid, `file:${music.path}`);
  assert.equal(music.duration, 180);
  assert.ok(music.tags.includes('combat'));
  assert.equal(music.playlistName, 'dScryb · Fantasy');
  assert.equal(forest.path, 'https://x/502.ogg');
  assert.ok(forest.repeat);
  assert.ok(!sword.repeat);
  assert.equal(sword.source, 'dscryb');
});

test('installed music modules that are off are listed from their folders', () => {
  const modules = [
    { id: 'sounder', active: false, packs: [{ type: 'Playlist' }] },
    { id: 'tavern-music', title: 'Tavern Music', active: false, packs: new Set([{ type: 'Playlist' }]) },
    { id: 'on-music', active: true, packs: [{ type: 'Playlist' }] },
    { id: 'maps', active: false, packs: [{ type: 'Scene' }] },
    { id: 'bare', active: false },
  ];
  assert.deepEqual(disabledPlaylistModules(modules, 'sounder'), [{ path: 'modules/tavern-music', source: 'Tavern Music', playlists: true }]);
});

test("a playlist module's files are music unless their folder says otherwise", () => {
  const folder = { path: 'modules/tavern-music', source: 'Tavern Music', playlists: true };
  const [song, fx] = folderItems(['modules/tavern-music/audio/Merry Jig.ogg', 'modules/tavern-music/sfx/Mug Clink.ogg'], { folderOf: () => folder });
  assert.equal(song.kind, 'music');
  assert.equal(fx.kind, 'sfx');
  const [door, fx2, amb] = folderItems(
    ['modules/tavern-music/assets/sounds/Door-Stone.ogg', 'modules/tavern-music/sounds/sound-fx/misc/Bell.ogg', 'modules/tavern-music/sounds/ambiences/Market.ogg'],
    { folderOf: () => folder },
  );
  assert.equal(door.kind, 'sfx');
  assert.equal(fx2.kind, 'sfx');
  assert.equal(amb.kind, 'ambience');
  const [plain] = folderItems(['sounds/Door Creak.ogg'], { folderOf: () => ({ path: 'sounds', source: 'x' }) });
  assert.equal(plain.kind, 'sfx', 'other sound folders still default to effects');
});

test('file names read as titles', async () => {
  const { fileTitle } = await import('../scripts/folder-sounds.js');
  assert.equal(fileTitle('bw_nihon_combat_music_loop_01.ogg'), 'Nihon Combat Music 01');
  assert.equal(fileTitle('bw_nihon_buddhist_chant_01_loop.ogg'), 'Nihon Buddhist Chant 01');
  assert.equal(fileTitle('Abandoned-Shack-(with-fireplace).ogg'), 'Abandoned Shack (with fireplace)');
  assert.equal(fileTitle("01 Highlander's Fate.mp3"), "01 Highlander's Fate");
  assert.equal(fileTitle('loop.ogg'), 'loop');
});

test('a descriptive numbered file keeps its own name, a bare one takes its folder', () => {
  const folder = { path: 'modules/towns', source: 'Towns', playlists: true };
  const [nihon, rat] = folderItems(['modules/towns/maps/00-nihon-audio-loops/bw_nihon_combat_music_loop_01.ogg', 'modules/towns/sounds/Rat/Rat_11.ogg'], { folderOf: () => folder });
  assert.equal(nihon.name, 'Nihon Combat Music 01');
  assert.equal(nihon.repeat, true);
  assert.equal(rat.name, 'Rat 11');
});
