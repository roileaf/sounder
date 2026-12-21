import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatPlaylistChoices, planCombatEnd, planCombatStart } from '../scripts/combat-plan.js';
import { effectiveFadeMs, formatTime, loopFor, nextLoop, shouldAdvance, trimSpan } from '../scripts/crossfade.js';
import { desiredLayers, oneShotVolume, planLayerChanges } from '../scripts/mix.js';
import { isWildcard, nextDelayMs, pickSrc, randomPan } from '../scripts/scheduler.js';

const scape = {
  layers: [
    { id: 'wind', src: 'wind.ogg', volume: 0.5, enabled: true },
    { id: 'rain', src: 'rain.ogg', volume: 0.8, enabled: true },
    { id: 'off', src: 'off.ogg', volume: 1, enabled: false },
    { id: 'nosrc', src: '', volume: 1, enabled: true },
  ],
};

test('desiredLayers applies mix overrides and master, skips off/empty/silent layers', () => {
  const out = desiredLayers(scape, { master: 0.5, mix: { rain: 0 } });
  assert.deepEqual(out, [{ id: 'wind', src: 'wind.ogg', volume: 0.25 }]);
  assert.deepEqual(desiredLayers(null, {}), []);
});

test('planLayerChanges starts, stops, re-levels and restarts on src change', () => {
  const current = new Map([
    ['wind', { src: 'wind.ogg', volume: 0.5 }],
    ['old', { src: 'old.ogg', volume: 1 }],
    ['rain', { src: 'rain-v1.ogg', volume: 0.8 }],
  ]);
  const plan = planLayerChanges(current, [
    { id: 'wind', src: 'wind.ogg', volume: 0.3 },
    { id: 'rain', src: 'rain.ogg', volume: 0.8 },
    { id: 'fire', src: 'fire.ogg', volume: 0.6 },
  ]);
  assert.deepEqual(plan.stop.sort(), ['old', 'rain']);
  assert.deepEqual(plan.start.map((s) => s.id).sort(), ['fire', 'rain']);
  assert.deepEqual(plan.volume, [{ id: 'wind', src: 'wind.ogg', volume: 0.3 }]);
});

test('planLayerChanges ignores tiny volume jitter', () => {
  const plan = planLayerChanges(new Map([['a', { src: 'a', volume: 0.5 }]]), [{ id: 'a', src: 'a', volume: 0.501 }]);
  assert.deepEqual(plan, { start: [], stop: [], volume: [] });
});

test('oneShotVolume scales with master', () => {
  assert.equal(oneShotVolume({ volume: 0.8 }, { master: 0.5 }), 0.4);
  assert.equal(oneShotVolume({ volume: 0.8 }, {}), 0.8);
});

test('nextDelayMs stays in range and tolerates reversed bounds', () => {
  assert.equal(nextDelayMs(10, 20, () => 0), 10000);
  assert.equal(nextDelayMs(10, 20, () => 0.999999), 20000);
  assert.equal(nextDelayMs(20, 10, () => 0), 10000);
});

test('pickSrc avoids immediate repeats when it can', () => {
  assert.equal(pickSrc([], null), null);
  assert.equal(pickSrc(['a'], 'a'), 'a');
  for (let i = 0; i < 20; i++) assert.notEqual(pickSrc(['a', 'b', 'c'], 'a', Math.random), 'a');
});

test('randomPan respects width', () => {
  assert.equal(randomPan(0.5, () => 0), -0.5);
  assert.equal(randomPan(0.5, () => 1), 0.5);
  assert.equal(randomPan(0, () => 1), 0);
  assert.equal(randomPan(5, () => 1), 1);
});

test('isWildcard', () => {
  assert.equal(isWildcard('sounds/birds/*.ogg'), true);
  assert.equal(isWildcard('sounds/bird?.ogg'), true);
  assert.equal(isWildcard('sounds/bird.ogg'), false);
});

test('effectiveFadeMs: own fade wins, default skips soundboards and interface, capped at half length', () => {
  assert.equal(effectiveFadeMs({ ownFadeMs: 2000, defaultSeconds: 5, channel: 'environment', mode: -1 }), 2000);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, channel: 'music', mode: 0 }), 4000);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, channel: 'music', mode: 1 }), 4000);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, channel: 'environment', mode: 2 }), 4000);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, channel: 'music', mode: -1 }), 0);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, channel: 'interface', mode: 0 }), 0);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, mode: -1, kind: 'music' }), 4000, 'music in a soundboard playlist still fades');
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 4, mode: 0, kind: 'sfx' }), 0, 'effects never fade');
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 0, channel: 'music', mode: 0 }), 0);
  assert.equal(effectiveFadeMs({ ownFadeMs: 0, defaultSeconds: 10, channel: 'music', mode: 0, duration: 6 }), 3000);
});

test('shouldAdvance fires inside the fade window only', () => {
  const base = { playing: true, repeat: false, mode: 0, duration: 120, fadeMs: 4000 };
  assert.equal(shouldAdvance({ ...base, currentTime: 100 }), false);
  assert.equal(shouldAdvance({ ...base, currentTime: 116 }), true);
  assert.equal(shouldAdvance({ ...base, currentTime: 116, repeat: true }), false);
  assert.equal(shouldAdvance({ ...base, currentTime: 116, mode: 2 }), false);
  assert.equal(shouldAdvance({ ...base, currentTime: 116, fadeMs: 0 }), false);
  assert.equal(shouldAdvance({ ...base, currentTime: 116, duration: Infinity }), false);
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65.9), '1:05');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(NaN), '--:--');
});

test('combat start remembers what was playing', () => {
  const plan = planCombatStart({
    combatSoundscapeId: 'battle',
    state: { id: 'forest', combat: null, extra: [{ id: 'x' }] },
    playingMusicUuids: ['t1'],
    directedUuid: 't1',
  });
  assert.deepEqual(plan, {
    activate: 'battle',
    playlist: null,
    music: null,
    skipScapeMusic: false,
    remember: { previousId: 'forest', previousTracks: ['t1'], previousDirected: 't1', previousExtra: [{ id: 'x' }] },
  });
  assert.equal(planCombatStart({ combatSoundscapeId: '', state: {} }), null, 'nothing to switch to');
  assert.equal(planCombatStart({ combatSoundscapeId: 'battle', state: { combat: {} } }), null, 'already in combat');
  assert.equal(planCombatStart({ combatSoundscapeId: 'battle', state: { id: 'battle' } }), null, 'already playing');
});

test('combat start falls back to the director pick', () => {
  const plan = planCombatStart({ autoMusicUuid: 'fight', state: { id: null }, playingMusicUuids: ['calm'] });
  assert.equal(plan.activate, null);
  assert.equal(plan.music, 'fight');
  assert.deepEqual(plan.remember.previousTracks, ['calm']);
  const stale = planCombatStart({ autoMusicUuid: 'fight', state: {}, playingMusicUuids: ['calm'], directedUuid: 'over' });
  assert.equal(stale.remember.previousDirected, null, 'only music still playing is remembered as the director\'s');
  assert.equal(planCombatStart({ autoMusicUuid: 'fight', state: {}, playingMusicUuids: ['fight'] }), null, 'already on it');
});

test('combat end restores the previous soundscape, music and live layers', () => {
  assert.deepEqual(
    planCombatEnd({ state: { combat: { previousId: 'forest', previousTracks: ['t1'], previousDirected: 't1', previousExtra: [{ id: 'r' }] } }, otherCombatRunning: false }),
    { activate: 'forest', resumeTracks: ['t1'], directed: 't1', restoreExtra: [{ id: 'r' }] },
  );
  assert.deepEqual(
    planCombatEnd({ state: { combat: { previousId: null } }, otherCombatRunning: false }),
    { activate: null, resumeTracks: [], directed: null, restoreExtra: [] },
  );
  assert.equal(planCombatEnd({ state: { combat: { previousId: 'x' } }, otherCombatRunning: true }), null);
  assert.equal(planCombatEnd({ state: { combat: null }, otherCombatRunning: false }), null);
});

test('a chosen combat playlist is the fight music, even over a combat soundscape', () => {
  const plan = planCombatStart({ combatPlaylistId: 'pl', autoMusicUuid: 'fight', state: { id: null }, playingMusicUuids: ['calm'] });
  assert.equal(plan.playlist, 'pl');
  assert.equal(plan.music, null, 'director pick not used');
  const both = planCombatStart({ combatPlaylistId: 'pl', combatSoundscapeId: 'battle', state: { id: 'forest' } });
  assert.equal(both.activate, 'battle');
  assert.equal(both.playlist, 'pl');
  assert.equal(both.skipScapeMusic, true);
  assert.equal(
    planCombatStart({ combatPlaylistId: 'pl', combatPlaylistPlaying: true, autoMusicUuid: 'fight', state: {} }),
    null,
    'already playing the combat playlist',
  );
});

test('combat playlist choices are non-empty music playlists, sorted', () => {
  const choices = combatPlaylistChoices(
    [
      { id: 't', name: 'Tavern', size: 4, music: true, combat: false },
      { id: 'a', name: 'Ambient', size: 5, music: false, combat: false },
      { id: 'e', name: 'Empty', size: 0, music: true, combat: true },
      { id: 'c', name: 'Boss', size: 2, music: true, combat: true },
      { id: 'b', name: 'Battle', size: 3, music: true, combat: true },
    ],
    'c',
  );
  assert.deepEqual(choices.map((c) => [c.id, c.selected]), [['b', false], ['c', true], ['t', false]]);
});

test('a soundscape layer switched off for now stays silent; the rest play', () => {
  const scape = { layers: [{ id: 'a', src: 'a.ogg', volume: 0.5, enabled: true }, { id: 'b', src: 'b.ogg', volume: 0.5, enabled: true }] };
  const out = desiredLayers(scape, { master: 1, mix: {}, extra: [], off: ['a'] });
  assert.deepEqual(out.map((l) => l.id), ['b']);
});

test('a paused layer is silent but the others play; the state keeps the pause', async () => {
  const { normalizeActiveState } = await import('../scripts/model.js');
  const scape = { layers: [{ id: 'a', src: 'a.ogg', volume: 0.5, enabled: true }] };
  const extra = [{ id: 'x', src: 'x.ogg', volume: 0.5, enabled: true }];
  const out = desiredLayers(scape, { master: 1, mix: {}, extra, off: [], paused: ['x'] });
  assert.deepEqual(out.map((l) => l.id), ['a']);
  assert.deepEqual(normalizeActiveState({ paused: ['x', 'x', ''] }).paused, ['x']);
  assert.deepEqual(normalizeActiveState({}).paused, []);
});

test('loopFor: the GM\'s loop choice carries to the next tracks, untouched until pressed', () => {
  assert.equal(loopFor(null, true), null, 'never pressed: a track keeps its own repeat');
  assert.equal(loopFor(false, true), false, 'loop off stays off on a track a pack set to repeat');
  assert.equal(loopFor(true, false), true, 'loop on carries to the next track');
  assert.equal(loopFor(false, false), null, 'already matches: no update');
  assert.equal(loopFor(true, true), null);
});

test('nextLoop: without a button press, a track after a non-looping one starts with loop off', () => {
  assert.equal(nextLoop(null, false, true), false, 'previous ended without loop: the pack\'s repeat is turned off');
  assert.equal(nextLoop(null, false, false), null, 'already off: nothing to change');
  assert.equal(nextLoop(null, true, false), null, 'never turns loop on unasked');
  assert.equal(nextLoop(null, null, true), null, 'no track before it: keep its own repeat');
  assert.equal(nextLoop(true, false, false), true, 'the button choice wins');
  assert.equal(nextLoop(false, true, true), false);
});

test('trimSpan: a track that starts without loop gets no end point, so turning loop on later still loops', () => {
  const silence = { lead: 1, tail: 4 };
  assert.deepEqual(trimSpan(silence, 120, { loop: false }), { loopStart: 1 });
  assert.deepEqual(trimSpan(silence, 120, { loop: true }), { loopStart: 1, loopEnd: 116 });
  assert.deepEqual(trimSpan({ lead: 0.1, tail: 0.1 }, 120, { loop: true }), {}, 'too little silence to cut');
  assert.deepEqual(trimSpan(silence, NaN, { loop: true }), { loopStart: 1 }, 'unknown length: no end point');
});
