import { MODULE_ID } from './constants.js';
import { effectiveFadeMs, isSequentialMode, nextLoop, shouldAdvance } from './crossfade.js';
import { getItem } from './library.js';
import { noteReason } from './play-reason.js';
import { soundEnd } from './playback-shaping.js';
import { SETTINGS, getSetting, onSettingChange, setSetting } from './settings.js';
import { TRANSITIONS, isMusicTrack, withTransition } from './transitions.js';

/**
 * Music player built on Foundry's own Playlist documents, so playback stays in sync
 * for every client through normal document updates.
 */

const MONITOR_MS = 200;
let monitorHandle = null;
/** Sound instances we already advanced past, so one track never triggers twice. */
const advanced = new WeakSet();

export const isActiveGM = () => game.user.isGM && (game.users.activeGM?.isSelf ?? true);

/**
 * Give music playlists without their own fade Sounder's default crossfade.
 * Foundry uses fadeDuration for both the fade-in on start and the fade-out on stop,
 * so starting the next track early produces a true overlap.
 */
export function installFadePatch() {
  const cls = CONFIG.PlaylistSound.documentClass;
  const proto = cls.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'fadeDuration')
    ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(proto), 'fadeDuration');
  if (!original?.get || proto.__sounderFadePatched) return;
  Object.defineProperty(proto, 'fadeDuration', {
    configurable: true,
    get() {
      const own = original.get.call(this);
      if (own > 0) return own;
      if (!getSetting(SETTINGS.crossfadeEnabled)) return 0;
      return effectiveFadeMs({
        ownFadeMs: 0,
        defaultSeconds: getSetting(SETTINGS.defaultCrossfade),
        channel: this.channel || this.parent?.channel,
        mode: this.parent?.mode,
        duration: this.sound?.duration,
        kind: getItem(this.uuid)?.kind ?? null,
      });
    },
  });
  proto.__sounderFadePatched = true;
}

/**
 * Music the director picked: as it nears its end the director chooses what follows, instead
 * of the track's playlist. The handler returns false to leave it to the playlist after all.
 */
let watched = null;
/** loopSeen: its repeat flag was looked at once; unlooped: Sounder turned that flag off. */
const watching = (uuid, loopSeen = false) => (uuid ? { uuid, fired: null, loopSeen, unlooped: false } : null);
let endingHandler = null;
export function setEndingHandler(fn) {
  endingHandler = fn;
}
export function watchEnding(uuid) {
  released = null;
  watched = watching(uuid);
  if (!saving && getSetting(SETTINGS.directedTrack) === (uuid ?? '')) return;
  saving += 1;
  setSetting(SETTINGS.directedTrack, uuid ?? '')
    .catch((err) => console.warn(`${MODULE_ID} | could not save which track the director follows`, err))
    .finally(() => {
      saving -= 1;
      adoptWatched();
    });
}
/** The director's track the GM stopped, and why it had played: starting it again hands it back. */
let released = null;

/** The music is being stopped: let go of the director's track, but remember it was the director's. */
export function releaseWatched() {
  const uuid = watchedTrack();
  const note = getSetting(SETTINGS.playReason);
  const kept = uuid ? { uuid, why: note?.uuid === uuid ? note : null } : released;
  watchEnding(null);
  released = kept;
}

export const watchedTrack = () => watched?.uuid ?? null;

/** Saves of the followed track still on their way; older values echoing back are ignored meanwhile. */
let saving = 0;

/** Follow the track the world says the director picked (another GM may have pressed Play). */
function adoptWatched({ onLoad = false } = {}) {
  if (saving) return;
  const uuid = getSetting(SETTINGS.directedTrack) || null;
  // Still repeating after a reload: a GM wanted that (a pack's own flag was cleared when it started).
  if (uuid !== watchedTrack()) watched = watching(uuid, onLoad);
}

/** On load: go on following the director's track if it is still on, and keep up with other GMs. */
export function syncWatched() {
  onSettingChange(SETTINGS.directedTrack, () => adoptWatched());
  const uuid = getSetting(SETTINGS.directedTrack);
  const track = uuid ? fromUuidSync(uuid) : null;
  if (track?.playing || track?.pausedTime) adoptWatched({ onLoad: true });
  else if (uuid && isActiveGM()) watchEnding(null);
}

function tickWatched() {
  if (!watched || !endingHandler) return;
  const track = fromUuidSync(watched.uuid);
  const sound = track?.sound;
  if (!track?.playing || !sound?.playing) return;
  if (!watched.loopSeen) {
    watched.loopSeen = true;
    if (clearPackLoop(track)) return;
  }
  if (track.repeat || watched.fired === sound) return;
  const end = soundEnd(track, sound);
  if (!Number.isFinite(end) || end <= 0) return;
  // Start the next one while this fades out, a little before Foundry's own end handling.
  if ((end - sound.currentTime) * 1000 > (track.fadeDuration || 0) + 500) return;
  watched.fired = sound;
  if (endingHandler(track)) return;
  // Nothing else fits, and its playlist has no next track either: go round again, not silent.
  if (watched?.unlooped && !isSequentialMode(track.parent?.mode)) setRepeat(track, true);
  watchEnding(null);
}

/**
 * Packs often ship every track set to repeat, so the director's pick would play forever and it
 * would never get to choose the next one. Its music moves on unless a GM asked for a loop. Looked
 * at once per track: a repeat turned on after that is the GM's.
 */
function clearPackLoop(track) {
  if (!track.repeat || loopChoice === true || !getSetting(SETTINGS.directorContinues)) return false;
  watched.unlooped = true;
  setRepeat(track, false);
  return true;
}

const setRepeat = (track, repeat) => track.update({ repeat }).catch((err) => console.warn(`${MODULE_ID} | could not set loop`, err));

/** GM-side loop that starts the next track while the current one fades out. */
export function startCrossfadeMonitor() {
  stopCrossfadeMonitor();
  monitorHandle = setInterval(tickCrossfade, MONITOR_MS);
}

export function stopCrossfadeMonitor() {
  if (monitorHandle) clearInterval(monitorHandle);
  monitorHandle = null;
}

function tickCrossfade() {
  if (!isActiveGM() || game.audio.locked) return;
  tickWatched();
  if (!getSetting(SETTINGS.crossfadeEnabled)) return;
  for (const playlist of game.playlists) {
    // A single track has nothing to crossfade into; Foundry's own end handling covers it.
    if (!playlist.playing || !isSequentialMode(playlist.mode) || playlist.sounds.size < 2) continue;
    for (const track of playlist.sounds) {
      const sound = track.sound;
      if (!track.playing || !sound?.playing || track.uuid === watched?.uuid) continue;
      const go = shouldAdvance({
        playing: true,
        repeat: track.repeat,
        mode: playlist.mode,
        duration: soundEnd(track, sound),
        currentTime: sound.currentTime,
        fadeMs: track.fadeDuration,
      });
      // Sound objects are reused when a track plays again, so clear the mark outside the tail.
      if (!go) {
        advanced.delete(sound);
        continue;
      }
      if (advanced.has(sound)) continue;
      advanced.add(sound);
      playlist.playNext(track.id).catch((err) => console.error(`${MODULE_ID} | crossfade failed`, err));
    }
  }
}

/* -------------------------------------------- */
/*  Player actions                              */
/* -------------------------------------------- */

export function getPlayingTracks() {
  const out = [];
  for (const playlist of game.playlists) {
    for (const track of playlist.sounds) {
      if (track.playing || track.pausedTime) out.push(track);
    }
  }
  return out;
}

export function playingMusicPlaylistIds() {
  return game.playlists
    .filter((p) => p.playing && (p.channel || 'music') === 'music')
    .map((p) => p.id);
}

/** Start a playlist, fading out any other music playlist so the two overlap. */
export async function playPlaylist(playlist, { exclusive = true, transition = TRANSITIONS.blend } = {}) {
  if (!playlist) return;
  return withTransition(transition, async () => {
    if (exclusive) await stopOtherMusic(playlist.id);
    return playlist.playAll();
  });
}

export async function stopOtherMusic(keepId = null) {
  const others = game.playlists.filter(
    (p) => p.id !== keepId && p.playing && (p.channel || 'music') === 'music',
  );
  await Promise.all(others.map((p) => p.stopAll()));
}

export async function playTrack(track, { exclusive = true } = {}) {
  if (!track?.parent) return;
  return withTransition(TRANSITIONS.blend, async () => {
    if (exclusive && (track.parent.channel || 'music') === 'music') await stopOtherMusic(track.parent.id);
    return track.parent.playSound(track);
  });
}

export async function togglePause(track) {
  if (!track) return;
  if (track.playing) {
    const time = track.sound?.currentTime ?? 0;
    return track.update({ playing: false, pausedTime: time });
  }
  if (released?.uuid === track.uuid) {
    const { why } = released;
    watchEnding(track.uuid);
    noteReason({ uuid: track.uuid }, why);
  }
  return track.parent.playSound(track);
}

export async function stopTrack(track) {
  if (!track) return;
  return track.parent.stopSound(track);
}

export async function skip(track, direction = 1) {
  const playlist = track?.parent;
  if (!playlist) return;
  // Music the director picked: it chooses the next one too, not the track's own playlist.
  if (direction > 0 && watched?.uuid === track.uuid && endingHandler?.(track)) return;
  if (isSequentialMode(playlist.mode)) return playlist.playNext(track.id, { direction });
  // Soundboard-style playlists: walk the sorted list by hand.
  const order = playlist.playbackOrder;
  const index = order.indexOf(track.id);
  const nextId = order[(index + direction + order.length) % order.length];
  const next = playlist.sounds.get(nextId);
  if (next) {
    await stopTrack(track);
    return playlist.playSound(next);
  }
}

/** Seek every client: stop with a resume point, then start again from it. */
export async function seek(track, seconds) {
  if (!track?.parent) return;
  const duration = track.sound?.duration;
  const time = Math.max(0, Number.isFinite(duration) ? Math.min(seconds, duration - 0.5) : seconds);
  await track.update({ playing: false, pausedTime: time });
  return track.parent.playSound(track);
}

export function setTrackVolume(track, volume) {
  if (!track) return;
  const v = Math.max(0, Math.min(1, Number(volume)));
  if (track.sound) track.sound.fade(v, { duration: 150 });
  track.debounceVolume(v);
}

/** The GMs' latest loop choice for music this session (null until a loop button is pressed). */
let loopChoice = null;
/** The loop of the last music track that stopped, and when: the next track follows it. */
let lastStopped = null;
/** How long after a track stops the next one still counts as following it. */
const FOLLOW_MS = 30_000;

export async function toggleRepeat(track) {
  if (!track) return;
  loopChoice = !track.repeat;
  // The mark tells the other GMs' browsers this was the button, so they follow the same choice.
  return track.update({ repeat: loopChoice }, { [MODULE_ID]: { loopButton: true } });
}

/** The loop of the music playing before `track`: one still fading out, else one that just stopped. */
function previousLoop(track) {
  for (const playlist of game.playlists ?? []) {
    for (const other of playlist.sounds ?? []) {
      if (other.playing && other.id !== track.id && isMusicTrack(other)) return !!other.repeat;
    }
  }
  return lastStopped && Date.now() - lastStopped.at < FOLLOW_MS ? lastStopped.repeat : null;
}

/**
 * A music track just started: give it the loop choice the GM made with the button, or, without
 * one, the loop of the track before it. A pack that ships its tracks set to repeat would
 * otherwise turn loop back on after a track that just ended. Every GM's browser keeps up with the
 * choice; only the active GM's writes it.
 */
export function carryLoop(track, changed, options = {}) {
  if (options?.[MODULE_ID]?.loopButton && 'repeat' in changed) loopChoice = !!changed.repeat;
  if (!('playing' in changed) || !game.user.isGM || !track.isOwner || !isMusicTrack(track)) return;
  if (changed.playing === false) {
    lastStopped = { repeat: !!track.repeat, at: Date.now() };
    return;
  }
  if (changed.playing !== true || !isActiveGM()) return;
  // Foundry may report the ended track and the next one in either order: decide once both are in.
  setTimeout(() => {
    if (!track.playing) return;
    const repeat = nextLoop(loopChoice, previousLoop(track), track.repeat);
    if (repeat !== null) setRepeat(track, repeat);
  }, 0);
}

export async function cycleMode(playlist) {
  if (!playlist) return;
  const M = CONST.PLAYLIST_MODES;
  // Simple player-facing cycle: in order -> shuffle -> all at once -> soundboard.
  const order = [M.SEQUENTIAL, M.SHUFFLE, M.SIMULTANEOUS, M.DISABLED];
  const next = order[(order.indexOf(playlist.mode) + 1) % order.length];
  return playlist.update({ mode: next });
}

export async function setPlaylistFade(playlist, seconds) {
  if (!playlist) return;
  const ms = Math.round(Math.max(0, Number(seconds) || 0) * 1000);
  return playlist.update({ fade: ms || null });
}
