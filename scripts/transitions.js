import { tempoOf } from './audio-analysis.js';
import { MODULE_ID } from './constants.js';
import { getItem } from './library.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * How one music track gives way to the next, on top of the crossfade:
 *   blend -> a filter sweep: the old track is muffled as it fades, the new one opens up
 *   drop  -> the old track cuts into a fading echo and the new one comes in fast (a fight starts
 *            or reaches its next stage)
 * The GM's browser marks the playlist update with the transition, and every browser plays it on
 * its own copy of the sounds. The volume fades themselves stay Foundry's.
 */
export const TRANSITIONS = Object.freeze({ blend: 'blend', drop: 'drop' });

/** What starts fight music: these hit hard, everything else blends. */
const DROPS = new Set(['fight', 'fightTurn', 'combatPlaylist', 'combatScape']);
export const transitionFor = (by) => (DROPS.has(by) ? TRANSITIONS.drop : TRANSITIONS.blend);

/** A fade shorter than this leaves no room for an effect. */
const MIN_FADE_MS = 1000;
/** How fast the new track is at full volume after a drop. */
const DROP_IN_MS = 600;
/** How fast the old track cuts out under its echo. */
const DROP_OUT_S = 0.4;
/** The muffled end of a sweep, in Hz. */
const CLOSED_HZ = 280;
const OPENING_HZ = 400;
/** A sound that takes longer than this to load starts plainly. */
const START_WITHIN_MS = 20_000;

/** @returns {boolean} is this playlist track music (by the library, or else its channel)? */
export function isMusicTrack(track) {
  const item = getItem(track.uuid);
  return item ? item.kind === 'music' : (track.channel || track.parent?.channel) === 'music';
}

let current = null;

/** Run a change of music; the playlist updates it makes carry this transition to every browser. */
export async function withTransition(kind, change) {
  const before = current;
  current = kind;
  try {
    return await change();
  } finally {
    current = before;
  }
}

/**
 * Which transition a playlist update calls for. One update that stops a track and starts another
 * (a playlist moving on by itself) blends; plainly starting or stopping gets none.
 */
export function chooseTransition(marked, { leaving, arriving }) {
  if (Object.hasOwn(TRANSITIONS, marked ?? '')) return marked;
  return leaving && arriving ? TRANSITIONS.blend : null;
}

/** Echo repeats on a dotted eighth of the track's beat, or at a middling pace when it has none. */
export function echoSeconds(tempo) {
  if (!(tempo > 0)) return 0.35;
  return Math.min(0.5, Math.max(0.2, (60 / tempo) * 0.75));
}

export function installTransitions() {
  Hooks.on('preUpdatePlaylist', (_playlist, changed, options) => {
    if (current && 'sounds' in changed) options[MODULE_ID] = { ...options[MODULE_ID], transition: current };
  });
  const proto = CONFIG.Playlist.documentClass.prototype;
  if (proto.__sounderTransitions) return;
  const original = proto._onUpdate;
  proto._onUpdate = function (changed, options, userId) {
    // Foundry starts and stops the sounds in here, so look at them before and after.
    const plan = safely(() => planFor(this, changed, options));
    const result = original.call(this, changed, options, userId);
    if (plan) safely(() => perform(plan));
    return result;
  };
  proto.__sounderTransitions = true;
}

function safely(fn) {
  try {
    return fn();
  } catch (err) {
    console.warn(`${MODULE_ID} | transition skipped`, err);
    return null;
  }
}

function planFor(playlist, changed, options) {
  if (!('sounds' in changed) || game.audio.locked || !getSetting(SETTINGS.djTransitions)) return null;
  const music = playlist.sounds.filter(isMusicTrack);
  // A pause keeps its place and stops at once: nothing to blend.
  const leaving = music.filter((t) => !t.playing && !t.pausedTime && t.sound?.playing);
  const arriving = music.filter((t) => t.playing && !t.sound?.playing);
  const kind = chooseTransition(options?.[MODULE_ID]?.transition, { leaving: leaving.length > 0, arriving: arriving.length > 0 });
  return kind ? { kind, leaving, arriving } : null;
}

/** When music last left, so a new track only sweeps open when it takes over from another. */
let lastLeft = -Infinity;

function perform({ kind, leaving, arriving }) {
  for (const track of leaving) {
    const fadeMs = track.fadeDuration;
    if (fadeMs < MIN_FADE_MS) continue;
    lastLeft = Date.now();
    leave(track.sound, kind, { seconds: fadeMs / 1000, tempo: tempoOf(track.path) });
  }
  const takesOver = Date.now() - lastLeft < 5000;
  for (const track of arriving) {
    if (track.sound && (kind === TRANSITIONS.drop || takesOver)) whenStarted(track, kind);
  }
}

/** Sounds waiting to load, with the listener that will start their transition. */
const waiting = new WeakMap();

function whenStarted(track, kind) {
  const { sound } = track;
  if (waiting.has(sound)) sound.removeEventListener('play', waiting.get(sound));
  const asked = Date.now();
  const start = () => {
    waiting.delete(sound);
    const fadeMs = track.fadeDuration;
    if (!track.playing || fadeMs < MIN_FADE_MS || Date.now() - asked > START_WITHIN_MS) return;
    // Foundry's own listener has just begun the usual fade-in; a drop comes in faster.
    if (kind === TRANSITIONS.drop) sound.fade(track.volume, { duration: Math.min(fadeMs, DROP_IN_MS), from: 0 });
    else safely(() => sweepOpen(sound, fadeMs / 1000));
  };
  waiting.set(sound, start);
  sound.addEventListener('play', start, { once: true });
}

/* -------------------------------------------- */
/*  Audio                                       */
/* -------------------------------------------- */

/**
 * The effects sit between the end of a sound's own chain and its volume. Foundry rebuilds that
 * chain whenever the sound starts, which drops them again.
 */
const chainEnd = (sound) => sound.effects.at(-1) ?? sound.sourceNode;

/** The sweep filter in a sound's chain, and the source it was put behind. */
const sweeps = new WeakMap();

function sweepFilter(sound, startHz) {
  const known = sweeps.get(sound);
  // Still opening when it already has to leave: close the same filter from where it is.
  if (known?.source === sound.sourceNode) return known.filter;
  const end = chainEnd(sound);
  const filter = sound.context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.value = startHz;
  end.disconnect();
  end.connect(filter);
  filter.connect(sound.gainNode);
  sweeps.set(sound, { filter, source: sound.sourceNode });
  return filter;
}

function ramp(param, from, to, seconds, now) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(from, now);
  param.exponentialRampToValueAtTime(to, now + seconds);
}

/** Wide open, a lowpass filter lets everything through unchanged, so it can stay in the chain. */
const openHz = (sound) => sound.context.sampleRate / 2;

export function sweepOpen(sound, seconds) {
  if (!sound.sourceNode || !sound.gainNode) return;
  const filter = sweepFilter(sound, OPENING_HZ);
  ramp(filter.frequency, OPENING_HZ, openHz(sound), seconds * 0.5, sound.context.currentTime);
}

/** @param {{seconds: number, tempo?: number}} options how long its fade-out takes */
export function leave(sound, kind, { seconds, tempo = 0 }) {
  if (!sound.sourceNode || !sound.gainNode) return;
  if (kind === TRANSITIONS.drop) return echoOut(sound, tempo);
  const filter = sweepFilter(sound, openHz(sound));
  ramp(filter.frequency, Math.min(filter.frequency.value, 18_000), CLOSED_HZ, seconds, sound.context.currentTime);
}

function echoOut(sound, tempo) {
  const { context, gainNode } = sound;
  const now = context.currentTime;
  const end = chainEnd(sound);
  const dry = context.createGain();
  const send = context.createGain();
  const delay = context.createDelay(1);
  const feedback = context.createGain();
  const tone = context.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2600;
  delay.delayTime.value = echoSeconds(tempo);
  feedback.gain.value = 0.55;
  for (const [param, level] of [[dry.gain, 1], [send.gain, 0.85]]) {
    param.setValueAtTime(level, now);
    param.linearRampToValueAtTime(0, now + DROP_OUT_S);
  }
  end.disconnect();
  end.connect(dry);
  dry.connect(gainNode);
  end.connect(send);
  send.connect(delay);
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  tone.connect(gainNode);
}
