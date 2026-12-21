import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { registerAutomation } from '../scripts/automation.js';
import { creatureVolume, evenGain, loudestMoment } from '../scripts/effect-level.js';
import { invalidateLibrary } from '../scripts/library.js';
import * as music from '../scripts/music.js';
import * as service from '../scripts/service.js';
import { registerSettings } from '../scripts/settings.js';

registerSettings();
registerAutomation();
const [old] = makePlaylist('Exploration', [{ name: 'Quiet Road', pausedTime: 30 }]);
const fights = makePlaylist('Combat', [{ name: 'Battle Drums' }, { name: 'Clash of Steel' }, { name: 'Heroic Battle' }]);
invalidateLibrary();

beforeEach(async () => {
  endCombat();
  await service.stopMusic();
  await setFromElsewhere('activeState', {});
  await wait(10);
});

test('Stop all keeps showing the track it stopped, not an older paused one', async () => {
  assert.equal(service.shownMusicTrack(), old, 'nothing heard yet: the paused track');
  await service.playMusic(fights[0].uuid);
  assert.equal(service.shownMusicTrack(), fights[0]);
  await service.stopEverything();
  assert.equal(fights.some((t) => t.playing), false);
  assert.equal(service.shownMusicTrack(), fights[0]);
});

test('fight music that was stopped stays off when the fight turns', async () => {
  const foe = { id: 'a', name: 'Ogre', system: { attributes: { hp: { value: 50, max: 50 } } } };
  const combat = makeCombat({ previous: { round: 0 }, combatants: [{ actor: foe }] });
  await fire('updateCombat', combat, { round: 1 });
  assert.ok(fights.some((t) => t.playing), 'the fight has music');
  await service.stopEverything();
  foe.system.attributes.hp.value = 5;
  await fire('updateActor');
  await wait(900);
  assert.equal(fights.some((t) => t.playing), false);
  assert.equal(combat.getFlag('sounder', 'directorStage'), 'turning');
});

test('while the music is on, a turn still changes it', async () => {
  const foe = { id: 'a', name: 'Ogre', system: { attributes: { hp: { value: 50, max: 50 } } } };
  await fire('updateCombat', makeCombat({ previous: { round: 0 }, combatants: [{ actor: foe }] }), { round: 1 });
  foe.system.attributes.hp.value = 5;
  await fire('updateActor');
  await wait(900);
  assert.ok(fights.find((t) => t.name === 'Heroic Battle').playing);
});

test('creature sounds land on one loudness', () => {
  const rate = 1000;
  // Mostly silence with one short burst: the burst is what counts.
  const burst = (level) => Float32Array.from({ length: 5000 }, (_, i) => (i >= 2000 && i < 2400 ? level : 0));
  assert.ok(Math.abs(loudestMoment(burst(0.5), rate) - 20 * Math.log10(0.5)) < 0.01);
  const heard = (loudest, peak) => loudest + 20 * Math.log10(evenGain({ loudest, peak }));
  assert.ok(Math.abs(heard(-7, 1) - heard(-15, 0.9)) < 0.01, 'both turned down to the same level');
  assert.ok(Math.abs(heard(-20, 0.3) - heard(-7, 1)) < 0.01, 'a quiet file with room is lifted to it');
  const lifted = evenGain({ loudest: -30, peak: 0.8 });
  assert.ok(lifted >= 1 && lifted * 0.8 * 0.8 <= 1.0001, 'never into distortion');
  assert.equal(evenGain({ loudest: -Infinity, peak: 0 }), 1, 'silence');
});

test("the director's track is the director's again when it is started after a stop", async () => {
  await service.applySuggestion({ musicUuid: fights[0].uuid });
  await wait(10);
  assert.equal(music.watchedTrack(), fights[0].uuid);
  await service.stopEverything();
  await service.stopEverything();
  assert.equal(music.watchedTrack(), null);
  await music.togglePause(fights[0]);
  await wait(10);
  assert.equal(music.watchedTrack(), fights[0].uuid);
  assert.equal(game.settings.get('sounder', 'playReason').by, 'suggestion');
});

test("a track the GM picked by hand stays with its playlist", async () => {
  await service.applySuggestion({ musicUuid: fights[0].uuid });
  await service.playMusic(fights[1].uuid);
  await service.stopEverything();
  await music.togglePause(fights[1]);
  await wait(10);
  assert.equal(music.watchedTrack(), null);
});

test('a creature effect in a soundscape is evened out on top of its own volume', async () => {
  globalThis.fetch = async () => ({ ok: true, headers: { get: () => '1000' }, arrayBuffer: async () => new ArrayBuffer(8) });
  const loud = Float32Array.from({ length: 44_100 }, (_, i) => (i % 2 ? 1 : -1));
  globalThis.OfflineAudioContext = class {
    decodeAudioData = async () => ({ numberOfChannels: 1, length: loud.length, sampleRate: 44_100, getChannelData: () => loud });
    startRendering = async () => ({ sampleRate: 44_100, getChannelData: () => loud });
  };
  const node = { connect: (next) => next, start() {} };
  for (const name of ['AudioBufferSourceNode', 'BiquadFilterNode']) globalThis[name] = function () { return node; };
  // Full scale (0 dB) hits the biggest cut, 14 dB: a fifth.
  assert.equal(await creatureVolume('roar.ogg', { at: 0.5 }), 0.1);
  assert.equal(await creatureVolume('roar.ogg'), 0.16);
  await setFromElsewhere('evenCreatures', false);
  assert.equal(await creatureVolume('roar.ogg', { at: 0.5 }), 0.5);
  await setFromElsewhere('evenCreatures', true);
});
