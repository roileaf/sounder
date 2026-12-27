import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSamples, audioTags, detectKey, combinePieces, detectScale, features, keyAffinity, keyName, levelGain, majorness, peakTime, silenceEdges, similarity, soundsLikeMusic, soundsLikeNoise } from '../scripts/audio-features.js';

const RATE = 11025;

function tone(seconds, freqs, { amp = 0.3, clickBpm = 0 } = {}) {
  const n = Math.floor(seconds * RATE);
  const out = new Float32Array(n);
  const beat = clickBpm ? Math.round((60 / clickBpm) * RATE) : 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    for (const f of freqs) x += Math.sin((2 * Math.PI * f * i) / RATE);
    x = (x / freqs.length) * amp;
    if (beat) {
      const t = i % beat;
      // A short decaying noise burst on each beat.
      if (t < 400) x += (Math.random() * 2 - 1) * 0.8 * Math.exp(-t / 80);
    }
    out[i] = x;
  }
  return out;
}

const C_MAJOR = [261.63, 329.63, 392.0];
const A_MINOR = [220.0, 261.63, 329.63];

test('major and minor chords read as major and minor', () => {
  const major = features(analyzeSamples(tone(6, C_MAJOR), RATE));
  const minor = features(analyzeSamples(tone(6, A_MINOR), RATE));
  assert.ok(major.majorness > 0, `major ${major.majorness}`);
  assert.ok(minor.majorness < 0, `minor ${minor.majorness}`);
  assert.ok(majorness([1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]) > 0);
});

test('a steady beat is found near its tempo, and louder means more energy', () => {
  const drums = features(analyzeSamples(tone(12, [110], { amp: 0.1, clickBpm: 120 }), RATE));
  assert.ok(Math.abs(drums.tempo - 120) <= 8 || Math.abs(drums.tempo - 60) <= 4, `tempo ${drums.tempo}`);
  assert.ok(drums.pulse > 0.2, `pulse ${drums.pulse}`);
  const quiet = features(analyzeSamples(tone(6, C_MAJOR, { amp: 0.02 }), RATE));
  const loud = features(analyzeSamples(tone(6, C_MAJOR, { amp: 0.5 }), RATE));
  assert.ok(loud.energy > quiet.energy + 20);
});

test('a track with no beat gets no tempo', () => {
  // A held chord: no onsets to repeat.
  assert.equal(features(analyzeSamples(tone(12, C_MAJOR), RATE)).tempo, 0);
});

test('the whole length is kept when only the start was analyzed', () => {
  assert.equal(features(analyzeSamples(tone(3, [440]), RATE, { duration: 240 })).duration, 240);
  // Too short to judge: only the length.
  assert.equal(analyzeSamples(new Float32Array(100), RATE)[0], 0);
});

test('mood tags come from how a track sounds, never against its name', () => {
  // [duration, energy, range, tempo, pulse, flux, brightness, majorness, build, version]
  const anthem = [200, -20, 10, 128, 0.5, 0.2, 0.2, 0.2, 0, -1, null, 0, 0, 0, 0, 7];
  assert.deepEqual(audioTags(anthem), ['combat', 'heroic']);
  const lullaby = [200, -30, 10, 70, 0.1, 0.14, 0.15, 0.15, 0, -1, null, 0, 0, 0, 0, 7];
  assert.deepEqual(audioTags(lullaby), ['calm']);
  const dirge = [200, -28, 10, 70, 0.1, 0.15, 0.12, -0.2, 0, -1, null, 0, 0, 0, 0, 7];
  assert.deepEqual(audioTags(dirge), ['dark', 'sad']);
  const brute = [200, -18, 20, 140, 0.5, 0.2, 0.12, -0.2, 0, -1, null, 0, 0, 0, 0, 7];
  assert.deepEqual(audioTags(brute), ['combat', 'boss', 'dark']);
  // Silence, or too short to judge.
  assert.deepEqual(audioTags([1, -120, 0, 0, 0, 0, 0, 0, 0, -1, null, 0, 0, 0, 0, 7]), []);
  assert.deepEqual(audioTags([5, -20, 10, 128, 0.5, 0.2, 0.2, 0.2, 0, -1, null, 0, 0, 0, 0, 7]), []);
  // A track whose name says combat is never heard as sad or calm, and the reverse.
  assert.deepEqual(audioTags(dirge, ['combat']), ['dark']);
  assert.deepEqual(audioTags(anthem, ['calm']), []);
  // Minor isn't dark by itself: a minor tavern dance with a lilting beat and a bright sound isn't.
  const jig = [200, -27, 10, 99, 0.63, 0.2, 0.166, -0.12, 0, 9, null, 0, 0, 0, 0, 7];
  assert.ok(!audioTags(jig).includes('dark'));
  assert.ok(!audioTags(dirge, ['tavern']).includes('dark'));
});

test('the key is found, named, and matched with its neighbours', () => {
  const C = 0;
  const G = 7;
  const Am = 12 + 9;
  const Em = 12 + 4;
  // C major scale weighted like a tune in C.
  assert.equal(detectKey([6, 0, 3, 0, 4, 4, 0, 5, 0, 3, 0, 2]).key, C);
  assert.equal(features(analyzeSamples(tone(6, C_MAJOR), RATE)).key, C);
  assert.equal(keyName(Am), 'A minor');
  assert.equal(keyName(-1), null);
  assert.equal(keyAffinity(C, C), 1);
  assert.equal(keyAffinity(C, Am), 0.8); // relative minor
  assert.equal(keyAffinity(C, G), 0.8); // a fifth up
  assert.equal(keyAffinity(Am, Em), 0.8);
  assert.equal(keyAffinity(C, 6), 0); // F# major: far away
  assert.equal(keyAffinity(C, -1), 0);
});

test('the scale is found on the keynote', () => {
  // A tune in D that uses B natural (Dorian), or B flat (natural minor), or C sharp (harmonic minor).
  const tune = (notes) => {
    const c = new Array(12).fill(0.05);
    for (const [pc, w] of notes) c[pc] = w;
    return c;
  };
  const D = 2;
  const Dm = 12 + D;
  const dorian = tune([[2, 1], [4, 0.5], [5, 0.7], [7, 0.5], [9, 0.8], [11, 0.6], [0, 0.5]]);
  const aeolian = tune([[2, 1], [4, 0.5], [5, 0.7], [7, 0.5], [9, 0.8], [10, 0.6], [0, 0.5]]);
  const harmonic = tune([[2, 1], [4, 0.5], [5, 0.7], [7, 0.5], [9, 0.8], [10, 0.6], [1, 0.6]]);
  assert.equal(detectScale(dorian, Dm), 'dorian');
  assert.equal(detectScale(aeolian, Dm), 'aeolian');
  assert.equal(detectScale(harmonic, Dm), 'harmonicMinor');
  // G major with an F natural: Mixolydian. With F sharp: plain major.
  const G = 7;
  assert.equal(detectScale(tune([[7, 1], [9, 0.5], [11, 0.7], [0, 0.5], [2, 0.8], [4, 0.5], [5, 0.6]]), G), 'mixolydian');
  assert.equal(detectScale(tune([[7, 1], [9, 0.5], [11, 0.7], [0, 0.5], [2, 0.8], [4, 0.5], [6, 0.6]]), G), 'ionian');
  assert.equal(detectScale(dorian, -1), null);
  assert.equal(detectScale(null, Dm), null);
});

test('silence before and after the sound is found, and capped', () => {
  const rate = 11025;
  const tone = (seconds) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate));
  const join = (...parts) => {
    const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };
  const quiet = (seconds) => new Float32Array(Math.round(seconds * rate));
  const { lead, tail } = silenceEdges(join(quiet(2), tone(5), quiet(3)), rate);
  assert.ok(Math.abs(lead - 2) < 0.1, `lead ${lead}`);
  assert.ok(Math.abs(tail - 3) < 0.1, `tail ${tail}`);
  assert.equal(silenceEdges(join(quiet(30), tone(1)), rate).lead, 10);
  assert.deepEqual(silenceEdges(quiet(4), rate), { lead: 0, tail: 0 });
});

test('a slow build is found; a track that starts strong has no peak to skip to', () => {
  const fps = 10;
  const build = Float32Array.from({ length: 600 }, (_, i) => (i < 300 ? 0.05 : 0.3));
  const t = peakTime(build, fps);
  assert.ok(t > 25 && t < 32, `peak ${t}`);
  assert.equal(peakTime(new Float32Array(600).fill(0.3), fps), 0);
  // A build that lands too early isn't worth skipping to.
  assert.equal(peakTime(Float32Array.from({ length: 600 }, (_, i) => (i < 40 ? 0.05 : 0.3)), fps), 0);
});

test('levelling lowers loud tracks and never lifts quiet ones', () => {
  assert.equal(levelGain(-25), 1);
  assert.equal(levelGain(-35), 1, 'a storm that is quiet on average keeps its thunder at the set volume');
  assert.ok(levelGain(-10) < 0.4);
  assert.equal(levelGain(-120), 1);
});

test('music inside an ambience file is noticed; rain is not', () => {
  const row = (tonality, pulse) => [120, -25, 10, 90, pulse, 0.2, 0.2, 0, 0, tonality > 0.5 ? 2 : -1, null, tonality, 0, 0, 0, 7];
  assert.equal(soundsLikeMusic(row(0.8, 0.25)), true);
  assert.equal(soundsLikeMusic(row(0.95, 0)), true);
  // A tavern crowd or a temple hum: tonal, but no beat.
  assert.equal(soundsLikeMusic(row(0.8, 0)), false);
  assert.equal(soundsLikeMusic(row(0.4, 0.2)), false);
});

test('tracks that sound alike score higher than tracks that do not', () => {
  const a = [120, -22, 10, 120, 0.5, 0.2, 0.2, 0.15, 0, 0, null, 0.8, 0, 0, 0, 7];
  const twin = [180, -23, 10, 122, 0.45, 0.205, 0.21, 0.12, 0, 7, null, 0.8, 0, 0, 0, 7];
  const lullaby = [180, -35, 10, 0, 0, 0.14, 0.1, -0.2, 0, 21, null, 0.6, 0, 0, 0, 7];
  assert.ok(similarity(a, twin) > 0.85);
  assert.ok(similarity(a, lullaby) < 0.4);
});

test('a long mix takes its beat from its busiest pieces', () => {
  const whole = [3600, -22, 12, 0, 0.1, 0.17, 0.15, -0.1, 0, 2, null, 0.4, 0.5, 3, 0, 7];
  const calm = [35, -30, 8, 0, 0, 0.15, 0.12, -0.1, 0, 2, null, 0.5, 0, 0, 0, 7];
  const fight = [35, -18, 12, 128, 0.55, 0.21, 0.18, -0.1, 0, 2, null, 0.6, 0, 0, 0, 7];
  const row = combinePieces(whole, [calm, fight, fight]);
  const f = features(row);
  assert.equal(f.tempo, 128);
  assert.equal(f.pulse, 0.55);
  assert.equal(f.flux, 0.21);
  assert.equal(f.key, 2);
  assert.equal(f.tail, 3);
  assert.ok(audioTags(row).includes('combat'));
});

test('a tavern dance is festive, not a fight', () => {
  // [duration, energy, range, tempo, pulse, flux, brightness, majorness, build, key, chroma, tonality, lead, tail, peak, version]
  const jig = [180, -24, 6.9, 83, 0.51, 0.189, 0.237, 0.153, 0, 0, null, 0.8, 0, 0, 0, 7];
  assert.deepEqual(audioTags(jig).filter((t) => t !== 'heroic'), ['festive']);
  // Battle music is as bright and rhythmic, but busier and swings wider.
  const battle = [180, -20, 14, 129, 0.64, 0.205, 0.19, 0.18, 0, 0, null, 0.8, 0, 0, 0, 7];
  assert.ok(!audioTags(battle).includes('festive'));
  assert.ok(audioTags(battle).includes('combat'));
  // Never festive against a name that says otherwise.
  assert.ok(!audioTags(jig, ['battle']).includes('festive'));
});

test('a crowd or a stream is noise; a slow, beatless piece is not', () => {
  const row = (pulse, flux, tonality) => [300, -29, 8, 0, pulse, flux, 0.2, 0.1, 0, 3, null, tonality, 0, 0, 0, 7];
  assert.equal(soundsLikeNoise(row(0.14, 0.233, 0.79)), true, 'market');
  assert.equal(soundsLikeNoise(row(0, 0.231, 0.24)), true, 'stream');
  assert.equal(soundsLikeNoise(row(0, 0.131, 0.81)), false, 'quiet camp music');
  assert.equal(soundsLikeNoise(row(0, 0.202, 0.67)), false, 'dark drone');
  assert.equal(soundsLikeNoise(row(0.5, 0.23, 0.6)), false, 'drums');
});
