import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { registerAutomation } from '../scripts/automation.js';
import { invalidateLibrary } from '../scripts/library.js';
import * as music from '../scripts/music.js';
import * as service from '../scripts/service.js';
import { getActiveState, registerSettings } from '../scripts/settings.js';

registerSettings();
registerAutomation();
const [calm] = makePlaylist('Exploration', [{ name: 'Forest Walk' }, { name: 'Neon City' }]);
const [battle] = makePlaylist('Combat', [{ name: 'Battle Drums' }]);
invalidateLibrary();

const rain = { id: 'rain', name: 'Rain', src: 'rain.ogg', volume: 0.5, enabled: true };

beforeEach(async () => {
  game.users.activeGM.isSelf = true;
  endCombat();
  await service.stopMusic();
  await setFromElsewhere('activeState', {});
  await wait(20);
});

test('stopping right after moving a level slider keeps the ambience stopped', async () => {
  await setFromElsewhere('activeState', { extra: [rain] });
  service.setLayerLevel('rain', 0.8);
  service.setMasterLevel(0.6);
  await service.stopSoundscape({ withMusic: false });
  await wait(300);
  assert.equal(getActiveState().extra.length, 0);
  assert.equal(getActiveState().master, 0.6, 'the level just set is kept');
});

test('a slider move does not undo what another GM did meanwhile', async () => {
  await setFromElsewhere('activeState', { extra: [rain] });
  service.setMasterLevel(0.4);
  await setFromElsewhere('activeState', { extra: [] });
  await wait(300);
  assert.equal(getActiveState().extra.length, 0);
  assert.equal(getActiveState().master, 0.4);
});

test('a slider level still reaches the state, and a pause pressed at once keeps it', async () => {
  await setFromElsewhere('activeState', { extra: [rain] });
  service.setLayerLevel('rain', 0.8);
  await service.togglePauseLayer('rain');
  await wait(300);
  assert.equal(getActiveState().mix.rain, 0.8);
  assert.deepEqual(getActiveState().paused, ['rain']);
});

test("a fight another GM starts gets its music on the active GM's browser", async () => {
  await service.playMusic(calm.uuid);
  const combat = makeCombat({ previous: { round: 0 } });
  await fire('updateCombat', combat, { round: 1, turn: 0 });
  assert.equal(battle.playing, true);
  assert.equal(calm.playing, false);
  assert.ok(getActiveState().combat);
});

test('the round that starts a fight counts once; stepping back to round 1 is not a start', async () => {
  await service.playMusic(calm.uuid);
  await fire('updateCombat', makeCombat({ previous: { round: 2 } }), { round: 1 });
  assert.equal(battle.playing, false);
  await fire('updateCombat', makeCombat({ previous: { round: 0 } }), { turn: 1 });
  assert.equal(battle.playing, false);
});

test('only the active GM starts the fight music', async () => {
  game.users.activeGM.isSelf = false;
  await fire('updateCombat', makeCombat({ previous: { round: 0 } }), { round: 1 });
  assert.equal(battle.playing, false);
});

async function fightAndBack() {
  const combat = makeCombat({ previous: { round: 0 } });
  await fire('updateCombat', combat, { round: 1 });
  assert.equal(battle.playing, true, 'the fight has its music');
  endCombat();
  await fire('deleteCombat', combat);
  assert.equal(calm.playing, true, 'the music from before is back');
}

test('after a fight the director follows its own music again', async () => {
  await service.applySuggestion({ musicUuid: calm.uuid });
  await fightAndBack();
  assert.equal(music.watchedTrack(), calm.uuid);
});

test('music the GM picked by hand stays with its playlist after a fight', async () => {
  await service.playMusic(calm.uuid);
  await fightAndBack();
  assert.equal(music.watchedTrack(), null);
});

test('the director still follows its music after a reload', async () => {
  await service.applySuggestion({ musicUuid: calm.uuid });
  await wait(20);
  const reloaded = await import('../scripts/music.js?reload');
  reloaded.syncWatched();
  assert.equal(reloaded.watchedTrack(), calm.uuid);
  calm.playing = false;
  const later = await import('../scripts/music.js?later');
  later.syncWatched();
  assert.equal(later.watchedTrack(), null, 'music that stopped before the reload is forgotten');
});

test("the active GM's browser follows music another GM took from the director", async () => {
  music.syncWatched();
  calm.playing = true;
  await setFromElsewhere('directedTrack', calm.uuid);
  assert.equal(music.watchedTrack(), calm.uuid);
});

test("a loop choice made by one GM is not undone by another GM's browser", async () => {
  const [first, second] = makePlaylist('Loops', [{ name: 'One', playing: true }, { name: 'Two', repeat: true }]);
  // This browser's own GM turned loop on earlier; another GM turns it off.
  await music.toggleRepeat(first);
  const [{ options }] = first.updates;
  first.repeat = false;
  music.carryLoop(first, { repeat: false }, options);

  const next = async () => {
    first.playing = false;
    music.carryLoop(first, { playing: false }, {});
    second.playing = true;
    music.carryLoop(second, { playing: true }, {});
    await wait(10);
  };
  game.users.activeGM.isSelf = false;
  await next();
  assert.equal(second.updates.length, 0, 'only the active GM writes');
  game.users.activeGM.isSelf = true;
  await next();
  assert.equal(second.repeat, false, 'the latest choice wins');
  second.playing = false;
});
