import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * Creature sounds at one loudness. Packs differ by 10 dB and more, so a badger could drown out a
 * dragon. Each file is measured once, when it is about to be offered, by its loudest moment: that
 * is what an effect is heard as. Syrinscape doesn't let a browser read its audio, so its effects
 * keep their own level.
 */

/** The volume creature sounds fired by hand play at, before the correction. */
export const CREATURE_VOLUME = 0.8;
/** The loudest moment all files are brought to, in dB. */
const TARGET_DB = -16;
const MAX_CUT_DB = -14;
const MAX_LIFT_DB = 9;
/** Bigger files are long recordings: not worth decoding for one press. */
const MAX_BYTES = 6_000_000;
/** How long a press waits for a file not measured yet. */
const WAIT_MS = 400;
/** The length of a "moment", and how far apart they are looked at, in seconds. */
const WINDOW = 0.4;
const STEP = 0.1;

/** The loudest 0.4 s of a sound, in dB. */
export function loudestMoment(samples, rate) {
  const window = Math.round(WINDOW * rate);
  const step = Math.round(STEP * rate);
  let best = 0;
  for (let from = 0; from < samples.length; from += step) {
    let sum = 0;
    const to = Math.min(samples.length, from + window);
    for (let i = from; i < to; i++) sum += samples[i] * samples[i];
    best = Math.max(best, sum / window);
  }
  return best > 0 ? 10 * Math.log10(best) : -Infinity;
}

/** Volume multiplier for a file: quiet ones are lifted only as far as they can go undistorted. */
export function evenGain({ loudest, peak }) {
  if (!Number.isFinite(loudest) || !(peak > 0)) return 1;
  const headroom = Math.max(0, -20 * Math.log10(peak * CREATURE_VOLUME));
  const db = Math.max(MAX_CUT_DB, Math.min(MAX_LIFT_DB, headroom, TARGET_DB - loudest));
  return 10 ** (db / 20);
}

async function measure(path) {
  const response = await fetch(path);
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) return 1;
  const audio = await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await response.arrayBuffer());
  let peak = 0;
  for (let c = 0; c < audio.numberOfChannels; c++) for (const x of audio.getChannelData(c)) peak = Math.max(peak, Math.abs(x));
  // Ears hear a low rumble as softer than a screech of the same strength (the usual K weighting).
  const context = new OfflineAudioContext(1, audio.length, audio.sampleRate);
  const source = new AudioBufferSourceNode(context, { buffer: audio });
  const low = new BiquadFilterNode(context, { type: 'highpass', frequency: 38 });
  const high = new BiquadFilterNode(context, { type: 'highshelf', frequency: 1500, gain: 4 });
  source.connect(low).connect(high).connect(context.destination);
  source.start();
  const heard = await context.startRendering();
  return evenGain({ loudest: loudestMoment(heard.getChannelData(0), heard.sampleRate), peak });
}

const gains = new Map();
let queue = Promise.resolve();

function gainFor(path) {
  if (!gains.has(path)) {
    // One at a time, so a scene full of creatures doesn't decode everything at once.
    const job = queue.then(() => measure(path)).catch((err) => {
      console.debug(`${MODULE_ID} | could not measure ${path}`, err);
      return 1;
    });
    queue = job;
    gains.set(path, job);
  }
  return gains.get(path);
}

/** Measure files that may be played soon. */
export function prepareLevels(paths) {
  if (getSetting(SETTINGS.evenCreatures)) for (const path of paths) gainFor(path);
}

/**
 * The volume a creature sound plays at.
 * @param {string} path
 * @param {{at?: number, own?: number}} [options] at: how loud it should be, on the volume scale
 *   all creature sounds share; own: what it plays at without evening out
 */
export async function creatureVolume(path, { at = CREATURE_VOLUME, own = at } = {}) {
  if (!path || !getSetting(SETTINGS.evenCreatures)) return own;
  const late = new Promise((resolve) => setTimeout(resolve, WAIT_MS, null));
  const gain = await Promise.race([gainFor(path), late]);
  if (gain === null) return own;
  // The lift leaves room at the shared volume; a sound set louder than that gets no extra.
  const volume = Math.min(at * gain, Math.max(at, CREATURE_VOLUME * gain));
  return Math.round(volume * 1000) / 1000;
}
