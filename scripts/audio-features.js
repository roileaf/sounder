/**
 * Listening to a track: tempo, energy, brightness, major or minor, and how it moves.
 * Pure: takes decoded samples, no Foundry and no Web Audio, so it runs in tests.
 *
 * Kept as a compact array per file so the shared analysis file stays small:
 *   [duration s, energy dB, dynamic range dB, tempo bpm, pulse 0-1, flux, brightness 0-1, majorness -1..1, build dB,
 *    key (0-11 major from C, 12-23 minor from C, -1 unknown),
 *    chroma (how much of each pitch class from C, 0-1: key and scale can be worked out again from it), version]
 */

export const FEATURES = Object.freeze(['duration', 'energy', 'range', 'tempo', 'pulse', 'flux', 'brightness', 'majorness', 'build', 'key', 'chroma', 'version']);

/** Bumped when the measuring changes, so older results are measured again. */
export const ANALYSIS_VERSION = 6;

const FRAME = 1024;
/** How strongly onsets must repeat to count as a beat. */
const MIN_PULSE = 0.12;
const HOP = 256;

/** In-place radix-2 FFT on separate real and imaginary arrays (length a power of two). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Krumhansl-Kessler key profiles, from C. */
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a, b) {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/**
 * The key a pitch-class profile fits best, and how major (positive) or minor (negative) it sounds:
 * best major key fit minus best minor.
 * @returns {{key: number, majorness: number}} key 0-11 major from C, 12-23 minor from C, -1 when unclear
 */
export function detectKey(chroma) {
  let major = -1;
  let minor = -1;
  let majorKey = 0;
  let minorKey = 0;
  for (let key = 0; key < 12; key++) {
    const rot = (p) => p.map((_, i) => p[(i - key + 12) % 12]);
    const a = correlate(chroma, rot(MAJOR));
    const b = correlate(chroma, rot(MINOR));
    if (a > major) [major, majorKey] = [a, key];
    if (b > minor) [minor, minorKey] = [b, key];
  }
  const best = Math.max(major, minor);
  // A weak fit means no clear tonal centre (drums, noise, atonal scores).
  const key = best < 0.5 ? -1 : major >= minor ? majorKey : 12 + minorKey;
  return { key, majorness: major - minor };
}

/** How major (positive) or minor (negative) a pitch-class profile sounds. */
export const majorness = (chroma) => detectKey(chroma).majorness;

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** "A minor", "E♭ major", or null. */
export function keyName(key) {
  if (!Number.isInteger(key) || key < 0 || key > 23) return null;
  return `${NOTES[key % 12]} ${key < 12 ? 'major' : 'minor'}`;
}

/**
 * Scales a piece can be in, as semitones above its keynote. The church modes plus harmonic minor,
 * which fantasy scores lean on for an old or eastern colour.
 */
export const SCALES = Object.freeze({
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
});

/** How much better than plain major or minor a mode must fit. */
const MODE_MARGIN = 0.06;

/** What a scale on `root` should sound like: its notes, with the keynote, fifth and third leaning hardest. */
function scaleProfile(steps, root) {
  const profile = new Array(12).fill(0);
  for (const step of steps) profile[(root + step) % 12] = 1;
  profile[root] += 1.5;
  const fifth = steps.includes(7) ? 7 : 6;
  profile[(root + fifth) % 12] += 0.8;
  const third = steps.includes(4) ? 4 : 3;
  profile[(root + third) % 12] += 0.5;
  return profile;
}

/**
 * Which scale a track uses on its keynote: the key says where home is (D), the notes it leans on say
 * how it gets there (D Dorian rather than D minor). Null when the key is unclear or nothing fits well.
 * @param {number[]} chroma pitch profile from C
 * @param {number} key see detectKey
 * @returns {string|null} a key of SCALES
 */
export function detectScale(chroma, key) {
  if (!Array.isArray(chroma) || chroma.length !== 12 || !Number.isInteger(key) || key < 0) return null;
  const root = key % 12;
  const minorKey = key >= 12;
  const plain = minorKey ? 'aeolian' : 'ionian';
  const plainFit = correlate(chroma, scaleProfile(SCALES[plain], root));
  let best = plain;
  let bestFit = plainFit;
  for (const [name, steps] of Object.entries(SCALES)) {
    // Stay on the right side of the key: a minor key isn't Lydian, a major one isn't Phrygian.
    if (name === plain || steps.includes(4) === minorKey) continue;
    const fit = correlate(chroma, scaleProfile(steps, root));
    // A mode is one note away from plain major or minor: it has to fit clearly better to count.
    if (fit > bestFit && fit - plainFit >= MODE_MARGIN) [best, bestFit] = [name, fit];
  }
  return bestFit >= 0.55 ? best : null;
}

/** Camelot wheel position (1-12) and letter: A minor, B major. Neighbours on the wheel mix smoothly. */
function camelot(key) {
  const minor = key >= 12;
  // A minor key shares its number with its relative major, three semitones up.
  const pc = (key + (minor ? 3 : 0)) % 12;
  // Steps of a fifth from C major = 8B (and A minor = 8A).
  const number = (((pc * 7) % 12) + 7) % 12 + 1;
  return { number, minor };
}

/**
 * How well two keys follow each other: 1 same key, 0.8 relative major/minor or a fifth apart,
 * 0 otherwise or when either is unknown.
 */
export function keyAffinity(a, b) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return 0;
  if (a === b) return 1;
  const x = camelot(a);
  const y = camelot(b);
  if (x.number === y.number) return 0.8;
  const step = Math.min((x.number - y.number + 12) % 12, (y.number - x.number + 12) % 12);
  return x.minor === y.minor && step === 1 ? 0.8 : 0;
}

/** Long frames for pitch: at 11 kHz a 1024-sample frame can't tell low notes apart. */
const PITCH_FRAME = 8192;

/** How much of each of the 12 pitch classes sounds across the track (80 Hz to 2 kHz). */
export function pitchProfile(samples, sampleRate) {
  const half = PITCH_FRAME / 2;
  const window = new Float32Array(PITCH_FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (PITCH_FRAME - 1)));
  const binHz = sampleRate / PITCH_FRAME;
  const pitchClass = new Int8Array(half).map((_, k) => {
    const hz = k * binHz;
    if (hz < 80 || hz > 2000) return -1;
    return ((Math.round(12 * Math.log2(hz / 440)) % 12) + 12 + 9) % 12; // A = 9
  });
  const chroma = new Array(12).fill(0);
  const re = new Float32Array(PITCH_FRAME);
  const im = new Float32Array(PITCH_FRAME);
  for (let start = 0; start + PITCH_FRAME <= samples.length; start += PITCH_FRAME) {
    for (let i = 0; i < PITCH_FRAME; i++) {
      re[i] = samples[start + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 1; k < half; k++) {
      const pc = pitchClass[k];
      if (pc >= 0) chroma[pc] += Math.hypot(re[k], im[k]);
    }
  }
  return chroma;
}

const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
const db = (x) => 20 * Math.log10(Math.max(x, 1e-6));

/**
 * @param {Float32Array} samples mono
 * @param {number} sampleRate
 * @param {{duration?: number}} [options] the whole file's length when `samples` is only its start
 * @returns {number[]} see FEATURES
 */
export function analyzeSamples(samples, sampleRate, { duration = samples.length / sampleRate } = {}) {
  const frames = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
  const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  if (frames < 8) return [round(duration, 1), -120, 0, 0, 0, 0, 0, 0, 0, -1, null, ANALYSIS_VERSION];

  const window = new Float32Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  const half = FRAME / 2;
  let prev = new Float32Array(half);
  const rms = new Float32Array(frames);
  const flux = new Float32Array(frames);
  let centroidSum = 0;
  let centroidWeight = 0;
  const binHz = sampleRate / FRAME;

  for (let f = 0; f < frames; f++) {
    const start = f * HOP;
    let sum = 0;
    for (let i = 0; i < FRAME; i++) {
      const x = samples[start + i];
      sum += x * x;
      re[i] = x * window[i];
      im[i] = 0;
    }
    rms[f] = Math.sqrt(sum / FRAME);
    fft(re, im);
    const mag = new Float32Array(half);
    let total = 0;
    let weighted = 0;
    let rise = 0;
    for (let k = 1; k < half; k++) {
      const m = Math.hypot(re[k], im[k]);
      mag[k] = m;
      total += m;
      weighted += m * k * binHz;
      const d = m - prev[k];
      if (d > 0) rise += d;
    }
    flux[f] = total ? rise / total : 0;
    if (total) {
      centroidSum += weighted;
      centroidWeight += total;
    }
    prev = mag;
  }

  // Loudness: the typical level of the sounding parts, and how far it swings.
  const levels = Array.from(rms, db).sort((a, b) => a - b);
  const loud = levels.filter((l) => l > -60);
  const energy = loud.length ? loud.reduce((s, l) => s + l, 0) / loud.length : -120;
  const range = loud.length ? percentile(loud, 0.9) - percentile(loud, 0.1) : 0;
  const third = Math.floor(frames / 3);
  const mean = (a, b) => {
    let s = 0;
    for (let i = a; i < b; i++) s += rms[i];
    return s / Math.max(1, b - a);
  };
  const build = db(mean(frames - third, frames)) - db(mean(0, third));

  // Rhythm: autocorrelation of the onset envelope between 60 and 180 bpm.
  const env = Float32Array.from(flux);
  const envMean = env.reduce((s, x) => s + x, 0) / frames;
  for (let i = 0; i < frames; i++) env[i] -= envMean;
  const framesPerSec = sampleRate / HOP;
  const minLag = Math.floor((60 / 180) * framesPerSec);
  const maxLag = Math.min(frames - 1, Math.ceil((60 / 60) * framesPerSec));
  let zero = 0;
  for (let i = 0; i < frames; i++) zero += env[i] * env[i];
  const ac = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i + lag < frames; i++) s += env[i] * env[i + lag];
    ac[lag] = s / Math.max(1, frames - lag);
  }
  // Only a real peak is a beat: the match fades as the lag grows, so the global best of a track
  // without a clear beat always sits at the fast end of the range.
  let bestLag = 0;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const s = ac[lag];
    if (s > best && s > ac[lag - 1] && s >= ac[lag + 1]) {
      best = s;
      bestLag = lag;
    }
  }
  // A beat every other bar is also a peak: take the faster beat when it's nearly as strong.
  const halfLag = Math.round(bestLag / 2);
  if (halfLag > minLag + 1) {
    let peak = halfLag;
    for (const lag of [halfLag - 1, halfLag + 1]) if (ac[lag] > ac[peak]) peak = lag;
    if (ac[peak] >= 0.8 * best) {
      bestLag = peak;
      best = ac[peak];
    }
  }
  // A very fast count is usually the subdivision of a slower beat: say the slower one when it's
  // nearly as strong (160 vs 80 BPM).
  const doubleLag = bestLag * 2;
  if (bestLag && (60 * framesPerSec) / bestLag > 140 && doubleLag <= maxLag + 1) {
    let peak = doubleLag;
    for (const lag of [doubleLag - 1, doubleLag + 1]) if (lag <= maxLag + 1 && ac[lag] > ac[peak]) peak = lag;
    if (ac[peak] >= 0.7 * best) {
      bestLag = peak;
      best = ac[peak];
    }
  }
  // A peak at either end of the search is no beat at all, just the envelope drifting.
  const atEdge = bestLag <= minLag + 1 || bestLag >= maxLag - 1;
  const strength = zero && !atEdge ? Math.max(0, Math.min(1, best / (zero / frames))) : 0;
  // A faint peak is noise, not a beat.
  const pulse = strength >= MIN_PULSE ? strength : 0;
  const tempo = pulse && bestLag ? (60 * framesPerSec) / bestLag : 0;
  const fluxMean = flux.reduce((s, x) => s + x, 0) / frames;
  const chroma = pitchProfile(samples, sampleRate);
  const tonal = detectKey(chroma);
  const peak = Math.max(...chroma) || 1;
  const brightness = centroidWeight ? centroidSum / centroidWeight / (sampleRate / 2) : 0;

  return [
    round(duration, 1),
    round(energy, 1),
    round(range, 1),
    Math.round(tempo),
    round(pulse),
    round(fluxMean, 3),
    round(brightness, 3),
    round(tonal.majorness, 3),
    round(build, 1),
    tonal.key,
    chroma.map((c) => round(c / peak)),
    ANALYSIS_VERSION,
  ];
}

/** Moods that can't both be true of one piece of music. */
const ACTIVE = ['combat', 'boss', 'heroic', 'tension'];
const QUIET = ['calm', 'sad'];
const CLASHES = Object.fromEntries([
  ...ACTIVE.map((t) => [t, QUIET.concat(['peaceful', 'tavern'])]),
  ...QUIET.map((t) => [t, ACTIVE.concat(['action', 'battle'])]),
  ['dark', ['tavern', 'peaceful', 'calm', 'festive', 'town', 'city']],
]);

/** Named view of a stored feature array, with the scale worked out from its pitch profile. */
export function features(row) {
  if (!Array.isArray(row)) return null;
  const f = Object.fromEntries(FEATURES.map((name, i) => [name, row[i] ?? (name === 'chroma' ? null : 0)]));
  f.scale = detectScale(f.chroma, f.key);
  return f;
}

/**
 * Mood tags a piece of music earns by how it sounds. Fixed thresholds, measured on a library
 * whose names already say what the tracks are: busy, struck onsets mark a fight (onset density
 * is what tells combat music apart; loudness mostly tells mastering apart), major and bright
 * reads heroic, minor and dark reads dark, slow, sparse and soft reads calm or sad.
 * @param {number[]} row stored features
 * @param {string[]} [nameTags] what the track's name says; heard moods never contradict it
 * @returns {string[]}
 */
/** Clearly major (or, negated, clearly minor), and just leaning that way. */
export const CLEARLY = 0.04;
const LEANS = 0.025;

export function audioTags(row, nameTags = []) {
  const f = features(row);
  if (!f || f.energy <= -100 || f.duration < 20) return [];
  const tags = [];
  const busy = f.flux >= 0.185;
  const sparse = f.flux <= 0.16;
  const driving = busy && f.pulse >= 0.3;
  if (driving) tags.push('combat');
  if (driving && f.majorness < 0 && f.range >= 16 && f.energy >= -21) tags.push('boss');
  if (f.majorness >= CLEARLY && f.flux >= 0.17 && f.brightness >= 0.16) tags.push('heroic');
  // Minor alone isn't dark (folk and tavern tunes are often minor): it also needs a dull, low sound
  // and no lilting dance beat.
  if (f.majorness <= -CLEARLY && f.brightness <= 0.135 && f.pulse < 0.55) tags.push('dark');
  if (sparse && f.majorness <= -LEANS && f.pulse <= 0.3) tags.push('sad');
  if (!driving && !sparse && f.majorness <= 0 && f.pulse <= 0.3) tags.push('tension');
  if (sparse && f.majorness > -LEANS && f.energy <= -24) tags.push('calm');
  // The name is a person's word for it: what the audio suggests never contradicts it.
  const named = new Set(nameTags);
  return tags.filter((t) => !(CLASHES[t] ?? []).some((c) => named.has(c)));
}
