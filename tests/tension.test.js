import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { currentSuggestion, registerAutomation, tensionAvailable, turnTension } from '../scripts/automation.js';
import { closePicks, contextTags, explainMatch, rank } from '../scripts/director.js';
import { invalidateLibrary } from '../scripts/library.js';
import * as music from '../scripts/music.js';
import * as service from '../scripts/service.js';
import { getActiveState, registerSettings } from '../scripts/settings.js';
import { TENSION_LEVELS, fightTension, tensionFit, tensionLevel } from '../scripts/tension.js';

registerSettings();
registerAutomation();
const forest = { id: 'forest', name: 'Dark Forest', active: true, getFlag: () => null, playlist: null };
game.scenes = Object.assign([forest], { active: forest, get: () => forest });
const songs = makePlaylist('Exploration', [
  { name: 'Forest Peaceful Calm' },
  { name: 'Forest Mystery' },
  { name: 'Forest Tension Suspense' },
  { name: 'Forest Dark Evil Tension' },
  { name: 'Forest Battle Combat' },
]);
const [calm, , , dread, battle] = songs;
invalidateLibrary();

const playing = () => songs.filter((t) => t.playing);
const dial = () => game.settings.get('sounder', 'tension');

beforeEach(async () => {
  endCombat();
  await setFromElsewhere('tension', 0);
  await setFromElsewhere('tensionDial', true);
  await setFromElsewhere('activeState', {});
  await setFromElsewhere('history', {});
  await service.stopMusic();
});

const track = (name, tags, intensity) => ({ uuid: name, name, kind: 'music', tags, intensity });
const at = (tension, extra = {}) => ({ ...contextTags({ sceneName: 'Dark Forest' }), tension, ...extra });

test('each level prefers its own moods and intensity', () => {
  const pool = [
    track('calm', ['forest', 'calm'], 0.1),
    track('mystery', ['forest', 'mystery'], 0.25),
    track('tense', ['forest', 'tension'], 0.45),
    track('menace', ['forest', 'dark', 'tension'], 0.6),
    track('dread', ['forest', 'dark', 'tension'], 0.85),
  ];
  const best = [1, 2, 3, 4, 5].map((level) => rank(pool, at(level), { kind: 'music' })[0].item.name);
  assert.deepEqual(best, ['calm', 'mystery', 'tense', 'menace', 'dread']);
});

test('between equal moods the scene decides, and fight music stays for fights', () => {
  const pool = [track('sea', ['water', 'dark', 'tension'], 0.8), track('wood', ['forest', 'dark', 'tension'], 0.8), track('fight', ['forest', 'dark', 'tension', 'combat'], 0.8)];
  assert.equal(rank(pool, at(5), { kind: 'music' })[0].item.name, 'wood');
});

test('a favourite does not win at every level, and peaceful moods mean nothing in a fight', () => {
  const pool = [track('calm', ['forest', 'calm'], 0.1), track('dread', ['forest', 'dark', 'tension'], 0.8)];
  assert.equal(rank(pool, at(5), { kind: 'music', history: { calm: 30 } })[0].item.name, 'dread');
  const fight = { combat: true };
  assert.deepEqual(rank(pool, at(5, fight), {}), rank(pool, at(0, fight), {}));
});

test('odd values are read as a level, and a track never heard goes by its moods', () => {
  assert.deepEqual([undefined, 'x', -3, 2.4, '4', 99].map(tensionLevel), [0, 0, 0, 2, 4, TENSION_LEVELS.length - 1]);
  assert.equal(tensionFit(track('a', ['calm'], null), 1), 4);
  assert.equal(tensionFit(track('a', ['calm'], 0.1), 0), 0);
  assert.deepEqual(explainMatch(track('a', ['forest', 'calm'], null), at(1)).tags, ['calm', 'forest']);
});

test('turning it up blends into darker music, which the director then follows', async () => {
  await service.playMusic(calm.uuid);
  await setFromElsewhere('history', {});
  await turnTension(5);
  await wait(10);
  assert.deepEqual(playing().map((t) => t.name), [dread.name]);
  assert.equal(music.watchedTrack(), dread.uuid);
  assert.equal(game.settings.get('sounder', 'playReason').by, 'tension');
  assert.deepEqual(game.settings.get('sounder', 'history'), {}, 'the scene does not learn it');
});

test('silence stays silent, but the suggestion follows the dial', async () => {
  await turnTension(1);
  assert.equal(playing().length, 0);
  assert.equal(currentSuggestion().music.item.uuid, calm.uuid);
  await turnTension(5);
  assert.equal(currentSuggestion().music.item.uuid, dread.uuid);
});

test('back to the scene plays what suits the scene, right away', async () => {
  await service.playMusic(calm.uuid);
  await turnTension(1);
  const [before] = playing();
  await turnTension(0);
  assert.equal(playing().length, 1);
  assert.notEqual(playing()[0], before);
  assert.equal(music.watchedTrack(), playing()[0].uuid);
});

test('back to the scene brings back the music of the soundscape that is on', async () => {
  const scape = await service.saveSoundscape({ name: 'Camp', music: { trackUuid: calm.uuid } });
  await service.activateSoundscape(scape.id);
  await turnTension(5);
  assert.equal(calm.playing, false);
  await turnTension(0);
  assert.deepEqual(playing(), [calm]);
});

test('a soundscape started with the dial turned brings its ambience, not its music', async () => {
  const scape = await service.saveSoundscape({ name: 'Camp by night', music: { trackUuid: calm.uuid } });
  // From silence.
  await turnTension(5);
  assert.deepEqual(playing(), []);
  await service.activateSoundscape(scape.id, { by: 'journal' });
  assert.equal(getActiveState().id, scape.id);
  assert.equal(calm.playing, false);
  assert.equal(playing().length, 1);
  // The dial's own pick plays on when another soundscape starts.
  const [dialed] = playing();
  const other = await service.saveSoundscape({ name: 'Other camp', music: { trackUuid: calm.uuid } });
  await service.activateSoundscape(other.id);
  assert.deepEqual(playing(), [dialed]);
  // Back to the scene: now the soundscape's own.
  await turnTension(0);
  assert.deepEqual(playing(), [calm]);
});

test('music picked by hand makes way for the dial when a soundscape starts', async () => {
  const scape = await service.saveSoundscape({ name: 'Camp', music: { trackUuid: calm.uuid } });
  await turnTension(5);
  await service.playMusic(calm.uuid);
  await service.activateSoundscape(scape.id);
  assert.equal(calm.playing, false);
  assert.equal(playing().length, 1);
});

test('turning the dial after a soundscape with a playlist changes the music', async () => {
  calm.parent.playAll = () => calm.parent.playSound(calm);
  const scape = await service.saveSoundscape({ name: 'Camp', music: { playlistId: calm.parent.id } });
  await service.activateSoundscape(scape.id);
  const [before] = playing();
  await turnTension(before === dread ? 1 : 5);
  assert.equal(playing().length, 1);
  assert.notEqual(playing()[0], before);
  assert.equal(getActiveState().id, scape.id, 'its ambience stays');
});

test('a soundscape without music leaves the music alone, dial or not', async () => {
  const scape = await service.saveSoundscape({ name: 'Rain only' });
  await service.playMusic(calm.uuid);
  await turnTension(0);
  await game.settings.set('sounder', 'tension', 5);
  await service.activateSoundscape(scape.id);
  assert.deepEqual(playing(), [calm]);
});

test('from light back to by fight changes the music to what the fight calls for', async () => {
  const mine = makePlaylist('More fights', [{ name: 'Forest Clash Battle' }, { name: 'Boss Battle Titan' }]);
  invalidateLibrary();
  makeCombat({ round: 1, combatants: [] });
  await service.playMusic(battle.uuid);
  await turnTension(1);
  const all = () => [...game.playlists].flatMap((p) => [...p.sounds]).filter((t) => t.playing);
  const [light] = all();
  await turnTension(0);
  assert.equal(all().length, 1);
  assert.notEqual(all()[0], light);
  assert.match(all()[0].name, /battle|combat/i);
  await Promise.all(mine.map((t) => t.parent.stopSound(t)));
});

test('only the last of several quick turns plays', async () => {
  await service.playMusic(battle.uuid);
  await Promise.all([turnTension(5), turnTension(3), turnTension(1)]);
  assert.equal(dial(), 1);
  assert.deepEqual(playing().map((t) => t.name), [calm.name]);
});

test('in a fight it picks how hard the fight music hits, and the stages wait', async () => {
  const fights = makePlaylist('Fights', [{ name: 'Forest Battle' }, { name: 'Forest Skirmish Combat' }, { name: 'Boss Battle Final' }]);
  invalidateLibrary();
  await service.playMusic(fights[0].uuid);
  makeCombat({ round: 1 });
  assert.equal(tensionAvailable(), true);
  await turnTension(5);
  assert.equal(fights[2].playing, true, 'epic: a boss track');
  await turnTension(1);
  assert.equal(fights[2].playing, false);
  assert.equal([...fights, battle].filter((t) => t.playing).length, 1);
  assert.equal(playing().every((t) => t === battle), true, 'still fight music');
  assert.equal(currentSuggestion().context.fightIntensity, TENSION_LEVELS[1].fight.intensity);
});

test('a fight starting or ending gives the dial back', async () => {
  await turnTension(4);
  const combat = makeCombat({ round: 1 });
  combat.previous = { round: 0 };
  await fire('updateCombat', combat, { round: 1 }, {}, 'gm');
  assert.equal(dial(), 0);
  await turnTension(4);
  endCombat();
  await fire('deleteCombat', combat, {}, 'gm');
  assert.equal(dial(), 0);
});

test('a fight left running on another scene does not hide the dial or make it a fight', async () => {
  makeCombat({ round: 1, scene: { id: 'elsewhere' } });
  assert.equal(tensionAvailable(), true);
  await service.playMusic(calm.uuid);
  await turnTension(5);
  assert.equal(dread.playing, true);
});

test('fight levels run from light to hard', () => {
  const pool = [0.35, 0.48, 0.6, 0.72, 0.88].map((i) => track(`f${i}`, ['combat'], i));
  const best = [1, 2, 3, 4, 5].map((level) => rank(pool, { ...at(level), combat: true, fightIntensity: fightTension(level).intensity }, { kind: 'music' })[0].item.intensity);
  assert.deepEqual(best, [0.35, 0.48, 0.6, 0.72, 0.88]);
  assert.equal(fightTension(0), null);
});

test('activating another scene gives the dial back to the scene', async () => {
  await turnTension(5);
  await fire('updateScene', forest, { active: true }, {}, 'gm');
  await wait(5);
  assert.equal(dial(), 0);
});

test('switched off, a dial left turned changes nothing', async () => {
  await turnTension(5);
  await setFromElsewhere('tensionDial', false);
  assert.equal(tensionAvailable(), false);
  const off = currentSuggestion().music.score;
  await setFromElsewhere('tension', 0);
  assert.equal(currentSuggestion().music.score, off);
});

test('the dial replaces the mood of a scene but keeps its place', () => {
  const pool = [track('grim', ['forest', 'dark'], null), track('soft', ['forest', 'calm'], null), track('sea', ['water', 'calm'], null)];
  assert.deepEqual(rank(pool, at(1), { kind: 'music' }).slice(0, 2).map((r) => r.item.name), ['soft', 'sea']);
  assert.equal(rank(pool, at(0), { kind: 'music' })[0].item.name, 'grim');
});

test('going round stays among tracks that fit about as well', () => {
  const picks = [{ item: { uuid: 'a' }, score: 8 }, { item: { uuid: 'b' }, score: 6 }, { item: { uuid: 'c' }, score: 3 }];
  assert.deepEqual(closePicks(picks).map((p) => p.item.uuid), ['a', 'b']);
  assert.deepEqual(closePicks([]), []);
});

test('dread takes in music that only sounds like a fight, never music named for one', () => {
  const heard = { ...track('heard', ['forest', 'dark', 'tension', 'combat'], 0.75), heardTags: ['combat'] };
  const named = track('named', ['forest', 'dark', 'tension', 'combat'], 0.75);
  const best = (level) => rank([heard, named, track('dark', ['forest', 'dark', 'tension'], 0.5)], at(level), { kind: 'music' }).map((r) => r.item.name);
  assert.equal(best(5)[0], 'heard');
  assert.equal(best(5).at(-1), 'named');
  assert.equal(best(4)[0], 'dark');
});

test('music of another place waits behind music that names none', () => {
  const pool = [track('port', ['water', 'calm'], 0.1), track('any', ['calm'], 0.2)];
  assert.equal(rank(pool, at(1), { kind: 'music' })[0].item.name, 'any');
});
