import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCombat, makePlaylist, setFromElsewhere } from './foundry-stand-in.js';
import { tempoAffinity } from '../scripts/audio-features.js';
import * as automation from '../scripts/automation.js';
import { scoreItem } from '../scripts/director.js';
import { invalidateLibrary } from '../scripts/library.js';
import { registerSettings } from '../scripts/settings.js';
import { chooseTransition, echoSeconds, installTransitions, transitionFor, withTransition } from '../scripts/transitions.js';

registerSettings();

/** Records what is wired to what, enough to follow the sound from its source to its volume. */
class Node {
  outputs = new Set();
  constructor(kind) {
    this.kind = kind;
    for (const name of ['gain', 'frequency', 'Q', 'delayTime']) {
      const ramps = [];
      const add = (value, at) => ramps.push({ value, at });
      this[name] = { value: 1, ramps, cancelScheduledValues() {}, setValueAtTime: add, exponentialRampToValueAtTime: add, linearRampToValueAtTime: add };
    }
  }
  connect(node) {
    this.outputs.add(node);
  }
  disconnect() {
    this.outputs.clear();
  }
}

function makeSound({ playing }) {
  const listeners = new Set();
  const sound = {
    playing,
    effects: [new Node('level')],
    sourceNode: new Node('source'),
    gainNode: new Node('volume'),
    fades: [],
    context: {
      currentTime: 10,
      sampleRate: 48_000,
      createGain: () => new Node('gain'),
      createDelay: () => new Node('delay'),
      createBiquadFilter: () => new Node('filter'),
    },
    fade: (volume, options) => void sound.fades.push({ volume, ...options }),
    addEventListener: (_name, fn) => listeners.add(fn),
    removeEventListener: (_name, fn) => listeners.delete(fn),
    start() {
      sound.playing = true;
      for (const fn of [...listeners]) fn();
      listeners.clear();
    },
  };
  sound.effects[0].connect(sound.gainNode);
  return sound;
}

const marks = [];
const hooks = {};
Hooks.on = (name, fn) => (hooks[name] = fn);

class Playlist {
  constructor(sounds) {
    this.sounds = sounds;
  }
  /** Foundry's part: the flags change, then each sound follows them. */
  apply(changes, options = {}) {
    const changed = { sounds: Object.entries(changes).map(([id, playing]) => ({ _id: id, playing })) };
    hooks.preUpdatePlaylist(this, changed, options);
    marks.push(options.sounder?.transition ?? null);
    for (const { _id, playing } of changed.sounds) this.sounds.find((s) => s.id === _id).playing = playing;
    this._onUpdate(changed, options, 'gm');
  }
  _onUpdate() {
    for (const track of this.sounds) if (!track.playing && track.sound.playing) track.sound.playing = false;
  }
}
globalThis.CONFIG = { Playlist: { documentClass: Playlist } };
installTransitions();

let old;
let next;
let playlist;
beforeEach(async () => {
  marks.length = 0;
  await setFromElsewhere('djTransitions', true);
  const track = (id, playing) => ({ id, uuid: id, path: `${id}.ogg`, channel: 'music', volume: 0.5, playing, fadeDuration: 4000, sound: makeSound({ playing }) });
  old = track('old', true);
  next = track('next', false);
  playlist = new Playlist([old, next]);
});

const after = (sound) => [...sound.effects.at(-1).outputs].map((n) => n.kind).sort();

test('a playlist moving on sweeps the old track shut and the new one open', () => {
  playlist.apply({ old: false, next: true });
  assert.deepEqual(after(old.sound), ['filter']);
  const [filter] = old.sound.effects.at(-1).outputs;
  assert.ok(filter.outputs.has(old.sound.gainNode), 'still reaches the volume');
  assert.ok(filter.frequency.ramps.at(-1).value < filter.frequency.ramps[0].value);
  assert.equal(filter.frequency.ramps.at(-1).at, 14, 'closed when the 4 second fade ends');
  next.sound.start();
  const [opening] = next.sound.effects.at(-1).outputs;
  assert.equal(opening.frequency.ramps.at(-1).value, 24_000, 'ends wide open, where the filter changes nothing');
});

test('a fight cuts the old track into an echo and comes in fast', async () => {
  await withTransition('drop', async () => {
    playlist.apply({ old: false });
    playlist.apply({ next: true });
  });
  assert.deepEqual(marks, ['drop', 'drop'], 'every browser is told');
  assert.deepEqual(after(old.sound), ['gain', 'gain']);
  next.sound.start();
  assert.deepEqual(next.sound.fades, [{ volume: 0.5, duration: 600, from: 0 }]);
  assert.deepEqual(after(next.sound), ['volume']);
});

test('stopping, pausing, short fades and the setting off are left alone', async () => {
  playlist.apply({ old: false });
  assert.deepEqual(after(old.sound), ['volume'], 'a plain stop');

  Object.assign(old, { playing: true, pausedTime: 12 }).sound.playing = true;
  playlist.apply({ old: false, next: true });
  assert.deepEqual(after(old.sound), ['volume'], 'a pause');

  Object.assign(old, { playing: true, pausedTime: null, fadeDuration: 500 }).sound.playing = true;
  Object.assign(next, { playing: false });
  playlist.apply({ old: false, next: true });
  assert.deepEqual(after(old.sound), ['volume'], 'a short fade');

  await setFromElsewhere('djTransitions', false);
  Object.assign(old, { playing: true, fadeDuration: 4000 }).sound.playing = true;
  Object.assign(next, { playing: false });
  playlist.apply({ old: false, next: true });
  assert.deepEqual(after(old.sound), ['volume'], 'switched off');
});

test('ambience is not swept', () => {
  old.channel = next.channel = 'environment';
  playlist.apply({ old: false, next: true });
  assert.deepEqual(after(old.sound), ['volume']);
});

test('which event gets which transition', () => {
  for (const by of ['fight', 'fightTurn', 'combatPlaylist', 'combatScape']) assert.equal(transitionFor(by), 'drop');
  for (const by of ['picked', 'follow', 'afterFight', undefined]) assert.equal(transitionFor(by), 'blend');
  assert.equal(chooseTransition('drop', { leaving: true, arriving: false }), 'drop');
  assert.equal(chooseTransition(undefined, { leaving: true, arriving: true }), 'blend');
  assert.equal(chooseTransition(undefined, { leaving: true, arriving: false }), null);
  assert.equal(chooseTransition('toString', { leaving: false, arriving: true }), null, 'only known names count');
  assert.equal(echoSeconds(120), 0.375);
  assert.equal(echoSeconds(0), 0.35);
  assert.equal(echoSeconds(300), 0.2);
});

test('similar tempos count, double time included', () => {
  assert.equal(tempoAffinity(120, 121), 1);
  assert.equal(tempoAffinity(60, 120), 1);
  const near = tempoAffinity(123, 117);
  assert.ok(near > 0.5 && near < 1);
  assert.equal(tempoAffinity(120, 90), 0);
  assert.equal(tempoAffinity(0, 120), 0);
});

test('a favourite only breaks ties in a fight', () => {
  const tags = new Map([['combat', 2], ['boss', 5]]);
  const item = (t) => ({ kind: 'music', tags: t });
  const fight = { tags, combat: true };
  assert.ok(scoreItem(item(['combat', 'boss']), fight) > scoreItem(item(['combat']), fight, 50));
  assert.ok(scoreItem(item(['combat']), fight, 3) > scoreItem(item(['combat']), fight));
});

test('a stage plays all 12 of its tracks before one comes round again', () => {
  const tracks = makePlaylist('Combat', Array.from({ length: 15 }, (_, i) => ({ name: `Battle ${String(i).padStart(2, '0')}` })));
  makePlaylist('Combat copies', [{ name: 'Battle 00', path: 'music/loops/Battle 00.ogg' }]);
  invalidateLibrary();
  makeCombat();
  const heard = [];
  let track = automation.nextDirectorCombatPick()?.item.uuid;
  const names = automation.directorCombatPicks().map((p) => p.item.name);
  assert.equal(new Set(names).size, 12, 'twelve different tracks, copies left out');
  for (let i = 0; i < 12; i++) {
    heard.push(track);
    track = automation.continueFightPick(tracks.find((t) => t.uuid === track)).item.uuid;
  }
  assert.equal(new Set(heard).size, 12);
  assert.equal(track, heard[0], 'then the one heard longest ago');
});
