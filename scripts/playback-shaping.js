import { levelFor, silenceFor } from './audio-analysis.js';
import { MODULE_ID } from './constants.js';
import { getItem } from './library.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * What the analysis heard shapes how music and ambience play, in every browser alike: tracks are
 * brought to the same loudness, and dead air at their start and end is skipped (also between loops).
 * Effects are left alone: they must hit exactly as recorded.
 */

/** Less silence than this isn't worth trimming. */
const MIN_TRIM = 0.3;

const shapedKinds = new Set(['music', 'ambience']);

/** Where a playlist sound really ends once its trailing silence is cut, in seconds. */
export function soundEnd(track, sound = track?.sound) {
  const duration = sound?.duration;
  if (!Number.isFinite(duration) || !getSetting(SETTINGS.trimSilence)) return duration;
  if (!shapedKinds.has(getItem(track.uuid)?.kind)) return duration;
  const { tail } = silenceFor(track.path);
  return tail >= MIN_TRIM ? Math.max(duration / 2, duration - tail) : duration;
}

export function installPlaybackShaping() {
  const proto = CONFIG.PlaylistSound.documentClass.prototype;
  if (proto.__sounderShaped) return;
  const create = proto._createSound;
  proto._createSound = function (...args) {
    const sound = create.apply(this, args);
    if (sound) shape(this, sound);
    return sound;
  };
  proto.__sounderShaped = true;
}

function shape(track, sound) {
  const play = sound.play.bind(sound);
  sound.play = function (options = {}) {
    try {
      const kind = getItem(track.uuid)?.kind;
      if (shapedKinds.has(kind)) {
        level(sound, track.path);
        trim(sound, track.path, options);
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | could not shape ${track.path}`, err);
    }
    return play(options);
  };
}

/** A gain stage in the sound's own effect chain, so the GM's volume slider still works as before. */
function level(sound, path) {
  const gain = getSetting(SETTINGS.levelVolume) ? levelFor(path) : 1;
  if (!sound.__sounderLevel) {
    if (gain === 1) return;
    sound.__sounderLevel = sound.context.createGain();
    sound.effects.push(sound.__sounderLevel);
  }
  sound.__sounderLevel.gain.value = gain;
}

function trim(sound, path, options) {
  if (!getSetting(SETTINGS.trimSilence) || options.loopStart !== undefined) return;
  Object.assign(options, trimWindow(path, sound.duration));
}

/** The part of a file worth playing: {loopStart, loopEnd}, either left out when there's nothing to cut. */
export function trimWindow(path, duration) {
  const { lead, tail } = silenceFor(path);
  const known = Number.isFinite(duration) ? duration : null;
  const out = {};
  if (lead >= MIN_TRIM && (!known || lead < known / 2)) out.loopStart = lead;
  if (tail >= MIN_TRIM && known && tail < known / 2) out.loopEnd = known - tail;
  return out;
}
