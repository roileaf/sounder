import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { registerAutomation } from '../scripts/automation.js';
import { invalidateLibrary } from '../scripts/library.js';
import * as music from '../scripts/music.js';
import * as service from '../scripts/service.js';
import { registerSettings } from '../scripts/settings.js';

registerSettings();
registerAutomation();
// A pack that ships every track set to repeat, as many do.
const packed = (name) => ({ name, repeat: true });
const fights = makePlaylist('Combat', [packed('Battle Drums'), packed('Clash of Steel'), packed('War March')]);
invalidateLibrary();
music.startCrossfadeMonitor();
after(() => music.stopCrossfadeMonitor());

const playing = () => fights.filter((t) => t.playing);

/** Foundry's side: a track that is on has a sound, `left` seconds from its end. */
function sound(track, left = 60) {
  track.sound = { playing: true, duration: 100, currentTime: 100 - left };
}

async function startFight() {
  await fire('updateCombat', makeCombat({ previous: { round: 0 } }), { round: 1 });
  const [track] = playing();
  assert.ok(track, 'the fight has music');
  sound(track);
  await wait(250);
  return track;
}

beforeEach(async () => {
  endCombat();
  await service.stopMusic();
  for (const track of fights) Object.assign(track, { repeat: true, sound: null, updates: [] });
  await setFromElsewhere('activeState', {});
  await wait(20);
});

test('a fight that starts from silence moves on from a track its pack set to repeat', async () => {
  const first = await startFight();
  assert.equal(first.repeat, false);
  sound(first, 0.3);
  await wait(300);
  assert.equal(playing().length, 1);
  assert.notEqual(playing()[0], first, 'another fight track follows');
  sound(playing()[0]);
  await wait(250);
  assert.equal(playing()[0].repeat, false, 'and that one will end too');
});

test('looping it by hand afterwards sticks', async () => {
  const first = await startFight();
  await first.update({ repeat: true });
  await wait(300);
  assert.equal(first.repeat, true);
});

test('a loop the GM set is still there after a reload', async () => {
  const first = await startFight();
  await first.update({ repeat: true });
  await wait(20);
  const reloaded = await import('../scripts/music.js?reload');
  reloaded.setEndingHandler(() => true);
  reloaded.syncWatched();
  music.stopCrossfadeMonitor();
  reloaded.startCrossfadeMonitor();
  await wait(300);
  reloaded.stopCrossfadeMonitor();
  music.startCrossfadeMonitor();
  assert.equal(first.repeat, true);
});

test('music the GM picked by hand keeps its own repeat', async () => {
  await service.playMusic(fights[0].uuid);
  sound(fights[0]);
  await wait(300);
  assert.equal(fights[0].repeat, true);
});

test('with the director not continuing the music, a pack track keeps repeating', async () => {
  await setFromElsewhere('directorContinues', false);
  const first = await startFight();
  assert.equal(first.repeat, true);
  await setFromElsewhere('directorContinues', true);
});

test('the only fight track there is goes round again instead of falling silent', async () => {
  const others = fights.splice(1, 2);
  const list = fights[0].parent;
  list.mode = CONST.PLAYLIST_MODES.DISABLED;
  invalidateLibrary();
  const first = await startFight();
  assert.equal(first.repeat, false);
  sound(first, 0.3);
  await wait(300);
  assert.equal(first.playing, true);
  assert.equal(first.repeat, true);
  fights.push(...others);
  list.mode = CONST.PLAYLIST_MODES.SEQUENTIAL;
  invalidateLibrary();
});

test('with loop pressed, the next director track loops too', async () => {
  const first = await startFight();
  await music.toggleRepeat(first);
  assert.equal(first.repeat, true);
  await service.stopMusic();
  await setFromElsewhere('activeState', {});
  const again = await startFight();
  assert.equal(again.repeat, true);
});
