import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { loadAnalysis } from '../scripts/audio-analysis.js';
import { ANALYSIS_VERSION, FEATURES } from '../scripts/audio-features.js';
import { invalidateLibrary } from '../scripts/library.js';
import { SoundscapeRunner } from '../scripts/runner.js';
import { registerSettings } from '../scripts/settings.js';

/** A Foundry sound that writes down what it is asked to do. */
class FakeSound {
  effects = [];
  playing = false;
  duration = 60;
  context = { createGain: () => ({ gain: { value: 1 } }) };
  calls = { play: [], fade: [], stop: [] };
  constructor(src) {
    this.src = src;
  }
  addEventListener() {}
  async load() {
    await wait(1);
    this.failed = this.src === 'broken.ogg';
  }
  async play(options) {
    this.playing = true;
    this.calls.play.push(options);
  }
  fade(volume) {
    this.calls.fade.push(volume);
  }
  stop(options) {
    this.playing = false;
    this.calls.stop.push(options);
  }
}

const made = [];
Object.assign(game.audio, {
  unlock: Promise.resolve(),
  environment: 'environment',
  interface: 'interface',
  create({ src }) {
    made.push(new FakeSound(src));
    return made.at(-1);
  },
});

/** A loud file (-8 dB) with 2 seconds of silence before it and 5 after. */
const heard = (values) => FEATURES.map((name) => ({ duration: 60, energy: -8, lead: 2, tail: 5, key: -1, chroma: null, version: ANALYSIS_VERSION, ...values })[name] ?? 0);
globalThis.fetch = async () => Response.json({ tracks: { 'rain.ogg': heard(), 'effects/Growl.ogg': heard(), 'music/Song.ogg': heard() }, overrides: {} });

registerSettings();
const [song] = makePlaylist('Songs', [{ name: 'Song' }]);
invalidateLibrary();
await loadAnalysis();

const layer = (data) => ({ id: 'rain', name: 'Rain', src: 'rain.ogg', volume: 0.5, enabled: true, ...data });
const show = (extra, state = {}) => setFromElsewhere('activeState', { extra, ...state });
let runner;

beforeEach(async () => {
  made.length = 0;
  runner = new SoundscapeRunner();
  await setFromElsewhere('levelVolume', true);
  await setFromElsewhere('trimSilence', true);
});

test('a layer loops without its silence, and a loud one is turned down', async () => {
  await show([layer()]);
  await runner.reconcile();
  const [sound] = made;
  const [options] = sound.calls.play;
  assert.equal(options.loop, true);
  assert.equal(options.loopStart, 2);
  assert.equal(options.loopEnd, 55);
  assert.ok(options.offset >= 2 && options.offset < 55, `starts inside the sound, not at ${options.offset}`);
  assert.equal(options.volume, 0.5, 'the slider level itself is untouched');
  assert.ok(sound.effects[0].gain.value < 1);
});

test('with both settings off a layer plays as the file is', async () => {
  await setFromElsewhere('levelVolume', false);
  await setFromElsewhere('trimSilence', false);
  await show([layer()]);
  await runner.reconcile();
  assert.equal(made[0].calls.play[0].loopStart, undefined);
  assert.equal(made[0].calls.play[0].loopEnd, undefined);
  assert.equal(made[0].effects.length, 0);
});

test('a layer Sounder has not listened to plays as the file is', async () => {
  await show([layer({ src: 'wind.ogg' })]);
  await runner.reconcile();
  assert.equal(made[0].calls.play[0].loopStart, undefined);
  assert.equal(made[0].effects.length, 0);
});

test('a slider move fades the layer that plays; it does not start again', async () => {
  await show([layer()]);
  await runner.reconcile();
  await show([layer()], { mix: { rain: 0.2 } });
  await runner.reconcile();
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].calls.fade, [0.2]);
});

test('a paused or removed layer stops; a new file on it starts in its place', async () => {
  await show([layer()]);
  await runner.reconcile();
  await show([layer()], { paused: ['rain'] });
  await runner.reconcile();
  assert.equal(made[0].playing, false);
  await show([layer({ src: 'wind.ogg' })]);
  await runner.reconcile();
  assert.equal(made[1].src, 'wind.ogg');
  assert.equal(made[1].playing, true);
});

test('one broken layer does not keep the others silent, and is tried again later', async () => {
  await show([layer({ id: 'bad', src: 'broken.ogg' }), layer()]);
  await runner.reconcile();
  assert.deepEqual([...runner.layers.keys()], ['rain']);
  assert.equal(await runner.togglePreview('bad', 'broken.ogg'), false);
  assert.equal(runner.isPreviewing('bad'), false);
});

test('previews of music and ambience are shaped alike; effects play exactly as recorded', async () => {
  await runner.togglePreview(song.uuid, song.path);
  assert.equal(made[0].calls.play[0].loopStart, 2);
  assert.ok(made[0].effects[0].gain.value < 1);
  await runner.togglePreview('growl', 'effects/Growl.ogg');
  assert.equal(made[1].calls.play[0].loopStart, undefined);
  assert.equal(made[1].effects.length, 0);
  assert.equal(await runner.togglePreview(song.uuid, song.path), false, 'a second press stops it');
  assert.equal(made[0].playing, false);
});
