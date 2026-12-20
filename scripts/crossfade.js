import { PLAYLIST_MODES } from './constants.js';

/** Playlist modes where tracks follow one another, so a crossfade makes sense. */
export function isSequentialMode(mode) {
  return mode === PLAYLIST_MODES.SEQUENTIAL || mode === PLAYLIST_MODES.SHUFFLE;
}

/**
 * Fade length in ms for a playlist track.
 * Uses the track's or playlist's own fade when set. Otherwise falls back to Sounder's default,
 * so starting and stopping music or ambience never cuts hard. Sound effects are left alone:
 * they must hit on their first frame. When the library knows the track's kind that decides;
 * otherwise soundboard playlists and the interface channel are treated as effects.
 */
export function effectiveFadeMs({ ownFadeMs, defaultSeconds, channel, mode, duration, kind = null }) {
  let fade = Number(ownFadeMs) > 0 ? Number(ownFadeMs) : 0;
  const effect = kind
    ? kind === 'sfx' || kind === 'sting'
    : mode === PLAYLIST_MODES.DISABLED || (channel ?? 'music') === 'interface';
  if (!fade && Number(defaultSeconds) > 0 && !effect) {
    fade = Number(defaultSeconds) * 1000;
  }
  if (fade <= 0) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    fade = Math.min(fade, Math.ceil(duration / 2) * 1000);
  }
  return fade;
}

/**
 * Should the next track start now, so it overlaps the fade-out of this one?
 * Lead is a small head start that covers the time the next file takes to begin.
 */
export function shouldAdvance({ playing, repeat, mode, duration, currentTime, fadeMs, leadMs = 150 }) {
  if (!playing || repeat || !isSequentialMode(mode)) return false;
  if (!(fadeMs > 0) || !Number.isFinite(duration) || duration <= 0) return false;
  const remainingMs = (duration - currentTime) * 1000;
  return remainingMs <= fadeMs + leadMs;
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * The repeat flag a newly started music track should get. Until the GM presses the loop button
 * (choice null) each track keeps its own flag; after that the choice carries over to the next
 * tracks, so "loop off" stays off even when a pack ships its tracks set to repeat.
 * @returns {boolean|null} the flag to set, or null to leave the track as it is
 */
/**
 * The loop a music track that just started should get (null = leave it): the GM's button choice;
 * without one, loop off if the track before it wasn't looping. Never turns loop on unasked.
 */
export function nextLoop(choice, previous, repeat) {
  return loopFor(choice ?? (previous === false ? false : null), repeat);
}

/**
 * Where to start and end a file to skip its silence: {loopStart, loopEnd}, each left out when
 * there's nothing to cut. The end is only set for a track that starts looping: Foundry turns an end
 * point on a non-looping track into a fixed play length that turning loop on later can't undo, so
 * the track would stop instead of looping. (A track that plays once is moved on before its
 * silence anyway.)
 */
export function trimSpan({ lead = 0, tail = 0 } = {}, duration, { loop = false, minTrim = 0.3 } = {}) {
  const known = Number.isFinite(duration) ? duration : null;
  const out = {};
  if (lead >= minTrim && (!known || lead < known / 2)) out.loopStart = lead;
  if (loop && tail >= minTrim && known && tail < known / 2) out.loopEnd = known - tail;
  return out;
}

export function loopFor(choice, repeat) {
  if (choice === null || choice === undefined) return null;
  return !!repeat === choice ? null : choice;
}
