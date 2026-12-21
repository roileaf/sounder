import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { registerAutomation } from '../scripts/automation.js';
import { invalidateLibrary } from '../scripts/library.js';
import { REASONS, forgetReason, pickReason, reasonFor } from '../scripts/play-reason.js';
import * as service from '../scripts/service.js';
import { getSetting, registerSettings } from '../scripts/settings.js';

const lang = JSON.parse(readFileSync(new URL('../lang/en.json', import.meta.url), 'utf8')).SOUNDER;

registerSettings();
registerAutomation();
const scene = { id: 'forest', name: 'Dark Forest', active: true, getFlag: () => null, playlist: null };
game.scenes = Object.assign([scene], { active: scene, get: () => scene });
game.users.get = () => null;
const [walk] = makePlaylist('Exploration', [{ name: 'Forest Walk' }]);
const [drums] = makePlaylist('Combat', [{ name: 'Battle Drums' }]);
invalidateLibrary();

const note = () => getSetting('playReason');

beforeEach(async () => {
  endCombat();
  scene.getFlag = () => null;
  await service.stopMusic();
  await setFromElsewhere('whyPlaying', true);
  await setFromElsewhere('combatPlaylist', '');
  await setFromElsewhere('directorMode', 'suggest');
  await setFromElsewhere('directorBuilds', true);
  await setFromElsewhere('soundscapes', []);
  await setFromElsewhere('activeState', {});
  await setFromElsewhere('playReason', {});
  await wait(10);
});

test('a track a GM starts says so', async () => {
  await service.playMusic(walk.uuid);
  await wait(10);
  assert.equal(note().by, 'picked');
  assert.equal(note().uuid, walk.uuid);
  assert.equal(note().user, 'gm');
});

test("the director's suggestion says which of the scene's tags it matched", async () => {
  await service.applySuggestion({ musicUuid: walk.uuid });
  await wait(10);
  assert.equal(note().by, 'suggestion');
  assert.ok(note().tags.includes('forest'));
});

test('autopilot, a linked soundscape and a journal each have their own reason', async () => {
  await setFromElsewhere('directorMode', 'auto');
  await setFromElsewhere('directorBuilds', false);
  await fire('updateScene', scene, { active: true });
  await wait(10);
  assert.equal(note().by, 'autopilot');
  await service.stopMusic();
  await setFromElsewhere('soundscapes', [{ id: 'bog', name: 'Bog', music: { trackUuid: walk.uuid } }]);
  scene.getFlag = () => 'bog';
  await fire('updateScene', scene, { active: true });
  await wait(10);
  assert.equal(note().by, 'sceneScape');
  assert.equal(note().name, 'Bog');
});

test('a fight and what comes back after it', async () => {
  await service.playMusic(walk.uuid);
  const combat = makeCombat({ previous: { round: 0 } });
  await fire('updateCombat', combat, { round: 1 });
  await wait(10);
  assert.equal(note().by, 'fight');
  assert.equal(note().uuid, drums.uuid);
  endCombat();
  await fire('deleteCombat', combat);
  await wait(10);
  assert.equal(note().by, 'afterFight');
  assert.equal(note().uuid, walk.uuid);
});

test('a combat playlist keeps its reason as it moves from track to track', async () => {
  const playlist = drums.parent;
  playlist.playAll = async () => void (drums.playing = true);
  await setFromElsewhere('combatPlaylist', playlist.id);
  await service.playCombatPlaylist();
  await wait(10);
  assert.equal(pickReason(note(), { uuid: 'another track', playlistId: playlist.id }).by, 'combatPlaylist');
});

test('music nobody noted came from its playlist, or the scene; Syrinscape stays silent about it', () => {
  const old = { by: 'picked', uuid: 'a' };
  assert.equal(pickReason(old, { uuid: 'b', playlistId: 'p', playlistName: 'P' }).by, 'playlist');
  assert.equal(pickReason(old, { uuid: 'b', playlistId: 'p', scenePlaylistId: 'p' }).by, 'scenePlaylist');
  assert.equal(pickReason({}, { uuid: 'syrinscape:e:1' }), null);
  assert.equal(pickReason({ by: 'nonsense', uuid: 'a' }, { uuid: 'a', playlistId: 'p' }).by, 'playlist');
});

test('music that stopped loses its reason, other music does not', async () => {
  await setFromElsewhere('playReason', { by: 'picked', uuid: 'a' });
  forgetReason({ uuid: 'b' });
  await wait(10);
  assert.equal(note().by, 'picked');
  forgetReason({ uuid: 'a' });
  await wait(10);
  assert.deepEqual(note(), {});
});

test('with the setting off nothing is noted or shown', async () => {
  await setFromElsewhere('whyPlaying', false);
  await service.playMusic(walk.uuid);
  await wait(10);
  assert.deepEqual(note(), {});
  assert.equal(reasonFor({ uuid: walk.uuid, playlist: walk.parent }), null);
});

test('every reason has its words', () => {
  for (const by of Object.keys(REASONS)) assert.ok(lang.Why[by], by);
});
