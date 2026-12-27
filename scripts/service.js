import { peakOf } from './audio-analysis.js';
import { ensureWorldTrack, isCompendiumUuid, trackFor } from './compendium-sounds.js';
import { fireMgs } from './mgs.js';
import { stopDscrybMusic } from './dscryb.js';
import { isAudioPath } from './folder-sounds.js';
import { MODULE_ID } from './constants.js';
import { biomeOf, explainMatch, rank, recordPlay, suggestMix } from './director.js';
import { bannedNow, currentContext, directorPool, getItem, getLibrary, isLongSound, isMusicSound } from './library.js';
import { banKey } from './never-suggest.js';
import { normalizeActiveState, normalizeLayer, normalizeOneShot, normalizeSoundscape, fixMusicLayers, fixSyrinscapeMusic, splitLongEffects } from './model.js';
import { creatureWords, mergeKin, soundscapeTagWeights, suggestCreatureEffects, suggestSpotEffects, systemTraits } from './spot-suggest.js';
import { playPlaylist, releaseWatched, watchEnding } from './music.js';
import { noteReason } from './play-reason.js';
import { creatureVolume } from './effect-level.js';
import * as syr from './syrinscape.js';
import { transitionFor, withTransition } from './transitions.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';
import { DIRECTOR_MODES, SETTINGS, getActiveState, getSetting, getSoundscape, getSoundscapes, setSetting } from './settings.js';

/**
 * GM-side actions. Changing the world setting is what makes every client
 * fade layers in and out (see runner.js), so the ambience functions only write state.
 * Music goes through Foundry's playlist documents, which sync themselves.
 */

function requireGM() {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | only a GM can control Sounder`);
}

/** Slider moves not saved yet: only the levels, so saving them never brings back anything else. */
let pendingLevels = null;

/** The current state with those levels in it. */
function stateWithLevels() {
  const state = getActiveState();
  if (!pendingLevels) return state;
  return { ...state, master: pendingLevels.master ?? state.master, mix: { ...state.mix, ...pendingLevels.mix } };
}

async function writeState(patch) {
  // Starting a soundscape (or none) brings back any of its layers switched off before.
  if ('id' in patch && !('off' in patch)) patch = { ...patch, off: [] };
  if ('id' in patch && !('paused' in patch)) patch = { ...patch, paused: [] };
  // Levels still waiting to be saved go along with this write, so they can't land after it.
  const state = normalizeActiveState({ ...stateWithLevels(), ...patch });
  pendingLevels = null;
  await setSetting(SETTINGS.activeState, state);
  return state;
}

/* -------------------------------------------- */
/*  Music                                       */
/* -------------------------------------------- */

const isMusicKind = (kind) => kind === 'music';

/** Playing tracks the library classifies as music (not ambience loops or effects). */
export function playingMusicTracks() {
  const out = [];
  for (const playlist of game.playlists) {
    for (const track of playlist.sounds) {
      if (!track.playing) continue;
      const item = getItem(track.uuid);
      if (item ? isMusicKind(item.kind) : (track.channel || playlist.channel) === 'music') out.push(track);
    }
  }
  return out;
}

/** A paused music track, so the player can offer to resume it. */
export function pausedMusicTrack() {
  for (const playlist of game.playlists) {
    for (const track of playlist.sounds) {
      if (track.playing || !track.pausedTime) continue;
      const item = getItem(track.uuid);
      if (item ? isMusicKind(item.kind) : (track.channel || playlist.channel) === 'music') return track;
    }
  }
  return null;
}

/** The music heard last: a track's uuid, or SYRINSCAPE_MUSIC. */
let lastMusic = null;
const SYRINSCAPE_MUSIC = 'syrinscape';
const lastMusicKey = () => `${MODULE_ID}.lastMusic.${game.world?.id ?? ''}`;

function rememberMusic(value) {
  if (lastMusic === value) return;
  lastMusic = value;
  try {
    sessionStorage.setItem(lastMusicKey(), value);
  } catch {
    /* storage is off */
  }
}

/**
 * The track the players' windows show: the one playing, else the one heard last, paused or stopped.
 * An older track that happens to be paused somewhere never takes its place. Null when nothing was
 * heard, or when Syrinscape's music is (or was) on.
 */
export function shownMusicTrack() {
  const playing = playingMusicTracks()[0];
  if (playing) {
    rememberMusic(playing.uuid);
    return playing;
  }
  if (syr.getSyrinscapeLive().music) {
    rememberMusic(SYRINSCAPE_MUSIC);
    return null;
  }
  try {
    lastMusic ??= sessionStorage.getItem(lastMusicKey());
  } catch {
    /* storage is off */
  }
  if (lastMusic === SYRINSCAPE_MUSIC) return null;
  return (lastMusic && fromUuidSync(lastMusic)) || pausedMusicTrack();
}

/** Uuids of all music playing, playlist tracks and Syrinscape music alike. */
export function playingMusicUuids() {
  const out = playingMusicTracks().map((t) => t.uuid);
  const live = syr.getSyrinscapeLive();
  if (live.music) out.push(`syrinscape:${live.music.sid}`);
  return out;
}

/** The music playing, by uuid and by file: the same file can sit in several playlists. */
export function playingMusicKeys() {
  return [...new Set([...playingMusicUuids(), ...playingMusicTracks().map((t) => t.path)])].filter(Boolean);
}

/** The ambience playing (layers, Syrinscape, playlist tracks), by uuid and by file. */
export function playingAmbienceKeys() {
  const state = getActiveState();
  const live = syr.getSyrinscapeLive();
  const layers = [...(getSoundscape(state.id)?.layers ?? []).filter((l) => l.enabled && !state.off.includes(l.id)), ...state.extra];
  const tracks = [];
  for (const playlist of game.playlists) {
    for (const track of playlist.sounds) if (track.playing && getItem(track.uuid)?.kind === 'ambience') tracks.push(track);
  }
  return [
    ...layers.flatMap((l) => [l.ref, l.src]),
    ...live.layers.map((l) => `syrinscape:${l.sid}`),
    ...tracks.flatMap((t) => [t.uuid, t.path]),
  ].filter(Boolean);
}

/** Why the director chose this: what it did, and the scene's tags the track matches. */
export function directorWhy(by, uuid) {
  const item = getItem(uuid);
  return { by, tags: item ? explainMatch(item, currentContext()).tags.slice(0, 3) : [] };
}

/**
 * Make one track the music. Other music fades out while it fades in.
 * @param {string} uuid
 * @param {{remember?: boolean, fromPeak?: boolean, why?: object}} [options] fromPeak: skip a slow
 *   intro and start where the track reaches full strength (combat), when that setting is on;
 *   why: what started it (see play-reason.js), a GM's own pick when left out; transition: how it
 *   takes over from the music before it (see transitions.js), by what started it when left out
 */
export async function playMusic(uuid, { why = { by: 'picked' }, transition = transitionFor(why?.by), ...options } = {}) {
  requireGM();
  return withTransition(transition, () => changeMusic(uuid, { why, ...options }));
}

async function changeMusic(uuid, { remember = true, fromPeak = false, why }) {
  // Music started by hand (or by a fight) follows its own playlist; the director lets go.
  watchEnding(null);
  if (isSyrinscapeUuid(uuid)) {
    const item = getItem(uuid);
    if (!item) return null;
    await Promise.all(playingMusicTracks().map((t) => t.parent.stopSound(t)));
    await syr.playMusicElement(item);
    noteReason({ uuid }, why);
    if (remember) await rememberPlay(uuid);
    return item;
  }
  await syr.stopMusicElement();
  await stopDscrybMusic();
  // A compendium track plays from a world copy of its playlist (imported once, the first time).
  const track = await ensureWorldTrack(uuid);
  if (!track?.parent) return null;
  const others = playingMusicTracks().filter((t) => t.uuid !== track.uuid);
  await Promise.all(others.map((t) => t.parent.stopSound(t)));
  if (!track.playing) {
    const peak = fromPeak && getSetting(SETTINGS.combatFromPeak) ? peakOf(track.path) : 0;
    // Start partway in for every client at once, the way a seek does.
    if (peak > 0) await track.update({ pausedTime: peak });
    noteReason({ uuid: track.uuid }, why);
    await track.parent.playSound(track);
  }
  if (remember) await rememberPlay(track.uuid);
  return track;
}

export async function stopMusic() {
  requireGM();
  releaseWatched();
  await Promise.all(playingMusicTracks().map((t) => t.parent.stopSound(t)));
  await syr.stopMusicElement();
}

/* -------------------------------------------- */
/*  Live ambience layers                        */
/* -------------------------------------------- */

function layerFromItem(item) {
  return normalizeLayer({ name: item.name, src: item.path, volume: item.volume || 0.5, ref: item.uuid });
}

export function isLiveLayer(uuid) {
  if (isSyrinscapeUuid(uuid)) return syr.isSyrinscapeLive(getItem(uuid)?.sid);
  const state = getActiveState();
  return (
    state.extra.some((l) => l.ref === uuid) ||
    !!getSoundscape(state.id)?.layers.some((l) => l.ref === uuid && !state.off.includes(l.id))
  );
}

/** Add or remove a library track as a looping layer on top of whatever is playing. */
export async function toggleLayer(uuid) {
  requireGM();
  const item = getItem(uuid);
  if (!item) return;
  if (item.source === 'syrinscape') {
    // Syrinscape music is music, never an ambience layer.
    if (isSyrinscapeMusic(item.sid)) {
      return syr.getSyrinscapeLive().music?.sid === item.sid ? syr.stopMusicElement() : playMusic(uuid);
    }
    const wasLive = syr.isSyrinscapeLive(item.sid);
    await syr.toggleLayerElement(item);
    if (!wasLive) await rememberPlay(uuid);
    return;
  }
  const state = getActiveState();
  // One of the soundscape's own layers: switch it off, or back on.
  const own = getSoundscape(state.id)?.layers.find((l) => l.ref === uuid && l.enabled && l.src);
  if (own) {
    const isOff = state.off.includes(own.id);
    await writeState({ off: isOff ? state.off.filter((id) => id !== own.id) : [...state.off, own.id] });
    return;
  }
  const has = state.extra.some((l) => l.ref === uuid);
  const extra = has ? state.extra.filter((l) => l.ref !== uuid) : [...state.extra, layerFromItem(item)];
  await writeState({ extra });
  if (!has) await rememberPlay(uuid);
}

export async function removeLayer(layerId) {
  requireGM();
  const state = getActiveState();
  const paused = state.paused.filter((id) => id !== layerId);
  if (state.extra.some((l) => l.id === layerId)) {
    await writeState({ extra: state.extra.filter((l) => l.id !== layerId), paused });
  } else if (getSoundscape(state.id)?.layers.some((l) => l.id === layerId)) {
    await writeState({ off: [...state.off, layerId], paused });
  }
}

/** Pause a layer (it fades out but stays listed), or bring it back. */
export async function togglePauseLayer(layerId) {
  requireGM();
  const state = getActiveState();
  const paused = state.paused.includes(layerId) ? state.paused.filter((id) => id !== layerId) : [...state.paused, layerId];
  await writeState({ paused });
}

/**
 * Apply a director suggestion (a GM took it, or the autopilot did): its music and its ambience
 * layers, replacing the live mix, or only its music when the ambience playing stays.
 */
export async function applySuggestion({ musicUuid = null, ambienceUuids = [], keepAmbience = false, by = 'suggestion' }) {
  requireGM();
  if (!keepAmbience) await replaceAmbience(musicUuid, ambienceUuids);
  const played = musicUuid ? await playMusic(musicUuid, { why: directorWhy(by, musicUuid) }) : null;
  // The director picked this music, so it picks what follows too.
  if (played && !isSyrinscapeUuid(musicUuid) && getSetting(SETTINGS.directorContinues)) watchEnding(played.uuid);
}

async function replaceAmbience(musicUuid, ambienceUuids) {
  const items = ambienceUuids.map(getItem).filter(Boolean);
  const layers = items.filter((i) => i.source !== 'syrinscape').map(layerFromItem);
  const syrLayers = items
    .filter((i) => i.source === 'syrinscape' && !isSyrinscapeMusic(i.sid))
    .map((i) => ({ sid: i.sid, name: i.name }));
  await writeState({ id: null, mix: {}, extra: layers });
  // Syrinscape keeps only what the suggestion asks for (its music is handled by playMusic).
  if (syr.canControlSyrinscape()) {
    const live = syr.getSyrinscapeLive();
    const keepMusic = isSyrinscapeUuid(musicUuid) ? live.music : null;
    await syr.applySet({ mood: null, music: keepMusic, layers: syrLayers });
  }
  for (const uuid of ambienceUuids) await rememberPlay(uuid);
}

/** Mark the start of director-picked combat music; live ambience keeps playing under it. */
export async function activateCombatMemory(remember) {
  requireGM();
  await writeState({ combat: remember });
}

/** Fade out everything Sounder knows about: music, soundscape and live layers. */
export async function stopEverything() {
  requireGM();
  const scape = getSoundscape(getActiveState().id);
  await writeState({ id: null, mix: {}, extra: [] });
  await stopScapeMusic(scape);
  await stopMusic();
  await syr.stopAllSyrinscape();
}

/** Turn what is playing now into a saved soundscape. */
/**
 * Spot effects that fit a soundscape, ready to add to it (skipping files it already uses).
 * @returns {object[]} normalized one-shots
 */
export function spotEffectsFor(scape, limit = 4) {
  const exclude = (scape.oneShots ?? []).flatMap((o) => o.srcs);
  const weights = soundscapeTagWeights(scape, getItem);
  return suggestSpotEffects(getLibrary(), weights, { limit, exclude }).map((s) => normalizeOneShot({ name: s.name, srcs: s.srcs }));
}

export async function saveLiveMix(name) {
  requireGM();
  const state = stateWithLevels();
  const base = getSoundscape(state.id);
  const music = playingMusicUuids()[0];
  const live = syr.getSyrinscapeLive();
  const layers = [
    ...(base?.layers ?? []).filter((l) => !state.off.includes(l.id)).map((l) => ({ ...l, volume: state.mix[l.id] ?? l.volume })),
    ...state.extra.map((l) => ({ ...l, id: null, volume: state.mix[l.id] ?? l.volume })),
  ];
  const draft = normalizeSoundscape({
    ...(base ?? {}),
    id: null,
    name: name || base?.name || game.i18n.localize('SOUNDER.NewSoundscape'),
    layers,
    music: { playlistId: null, trackUuid: music ?? base?.music.trackUuid ?? null },
    syrinscape: { mood: live.mood, layers: live.layers },
  });
  // A new soundscape comes with a few fitting spot effects, to review in the editor.
  if (!draft.oneShots.length && getSetting(SETTINGS.autoSpotEffects)) draft.oneShots = spotEffectsFor(draft);
  const scape = await saveSoundscape(draft);
  await writeState({ id: scape.id, mix: {}, extra: [] });
  return scape;
}

/* -------------------------------------------- */
/*  Soundscapes                                 */
/* -------------------------------------------- */

export async function saveSoundscape(raw) {
  requireGM();
  const scape = normalizeSoundscape(raw);
  const list = getSoundscapes();
  const index = list.findIndex((s) => s.id === scape.id);
  if (index >= 0) list[index] = scape;
  else list.push(scape);
  await setSetting(SETTINGS.soundscapes, list);
  return scape;
}

export async function deleteSoundscape(id) {
  requireGM();
  if (getActiveState().id === id) await stopSoundscape();
  await setSetting(
    SETTINGS.soundscapes,
    getSoundscapes().filter((s) => s.id !== id),
  );
  if (getSetting(SETTINGS.combatSoundscape) === id) await setSetting(SETTINGS.combatSoundscape, '');
  for (const scene of game.scenes.filter((s) => s.getFlag(MODULE_ID, 'soundscape') === id)) {
    await scene.unsetFlag(MODULE_ID, 'soundscape');
  }
}

export async function duplicateSoundscape(id) {
  const source = getSoundscape(id);
  if (!source) return null;
  const copy = foundry.utils.deepClone(source);
  copy.id = foundry.utils.randomID(16);
  copy.name = `${source.name} (${game.i18n.localize('SOUNDER.Copy')})`;
  return saveSoundscape(copy);
}

/** Set by automation.js: plays music for the tension dial, true when it took care of it. */
let dialMusic = { on: () => false, play: async () => false };
export const setDialMusic = (dial) => (dialMusic = dial);

/**
 * Make a soundscape the one playing. Its music (a track or a playlist) takes over the music, unless
 * the tension dial is turned: then the soundscape brings its ambience and the dial picks the music.
 * @param {string} id
 * @param {{combat?:object|null, extra?:object[], skipMusic?: boolean, leaveOut?: Set<string>, by?: string}} [options]
 *   leaveOut: files (or Syrinscape ids) of its layers that stay silent; by: what started it
 */
export async function activateSoundscape(id, { combat, extra = [], skipMusic = false, leaveOut = new Set(), by = 'soundscape' } = {}) {
  requireGM();
  const scape = getSoundscape(id);
  if (!scape) throw new Error(`${MODULE_ID} | unknown soundscape ${id}`);
  const prev = getActiveState();
  const off = scape.layers.filter((l) => leaveOut.has(l.src)).map((l) => l.id);
  await writeState({ id, mix: {}, extra, off, combat: combat === undefined ? prev.combat : combat });
  const ownMusic = !skipMusic && !!(scape.music.trackUuid || scape.music.playlistId);
  const dialed = ownMusic && dialMusic.on();

  if (syr.canControlSyrinscape()) {
    const live = syr.getSyrinscapeLive();
    // A soundscape without music leaves the current music alone, Syrinscape's included.
    const music = !ownMusic || dialed || isSyrinscapeUuid(scape.music.trackUuid) ? live.music : null;
    const layers = scape.syrinscape.layers.filter((l) => !isSyrinscapeMusic(l.sid) && !leaveOut.has(`syrinscape:${l.sid}`));
    await syr.applySet({ mood: scape.syrinscape.mood, music, layers });
    // The soundscape's own music wins over music the mood brings.
    if (ownMusic && scape.syrinscape.mood) syr.quietMoodMusic(scape.syrinscape.mood.sid);
  }
  if (dialed && (await dialMusic.play())) return scape;
  if (!skipMusic) await playSoundscapeMusic(scape, { by, before: getSoundscape(prev.id) });
  return scape;
}

/**
 * Start a soundscape's own music.
 * @returns {Promise<boolean>} false when it has none (that still exists)
 */
export async function playSoundscapeMusic(scape, { by = 'soundscape', before = null } = {}) {
  requireGM();
  const why = { by, name: scape.name };
  if (isSyrinscapeUuid(scape.music.trackUuid) || isCompendiumUuid(scape.music.trackUuid) || scape.music.trackUuid?.startsWith('file:') || (scape.music.trackUuid && fromUuidSync(scape.music.trackUuid))) {
    await playMusic(scape.music.trackUuid, { remember: false, why });
    return true;
  }
  if (scape.music.playlistId) {
    const playlist = game.playlists.get(scape.music.playlistId);
    if (playlist && !playlist.playing) {
      // The last soundscape's playlist may hold ambience tracks that stopMusic() leaves alone.
      if (before?.music.playlistId !== scape.music.playlistId) await stopScapeMusic(before);
      const transition = transitionFor(by);
      await withTransition(transition, stopMusic);
      noteReason({ playlist: playlist.id }, why);
      await playPlaylist(playlist, { exclusive: false, transition });
    }
    return !!playlist;
  }
  return false;
}

/** Stop the soundscape's ambience. Its music stops too when `withMusic` is set. */
export async function stopSoundscape({ withMusic = true, combat = null, extra = [] } = {}) {
  requireGM();
  const scape = getSoundscape(getActiveState().id);
  await writeState({ id: null, mix: {}, extra, combat });
  // Syrinscape loops and moods are ambience too, whether a soundscape started them or not.
  const live = syr.getSyrinscapeLive();
  if (syr.canControlSyrinscape() && (live.mood || live.layers.length)) {
    await syr.applySet({ mood: null, music: live.music, layers: [] });
  }
  if (!scape || !withMusic) return;
  await stopScapeMusic(scape);
}

/** Stop the music a soundscape started: its track, or its whole playlist (whatever the tracks are tagged). */
async function stopScapeMusic(scape) {
  if (!scape) return;
  if (isSyrinscapeUuid(scape.music.trackUuid)) {
    await syr.stopMusicElement();
  } else if (scape.music.trackUuid) {
    const track = trackFor(scape.music.trackUuid);
    if (track?.playing) await track.parent.stopSound(track);
  } else if (scape.music.playlistId) {
    const playlist = game.playlists.get(scape.music.playlistId);
    if (playlist?.playing) await playlist.stopAll();
  }
}

export async function toggleSoundscape(id) {
  if (getActiveState().id === id) return stopSoundscape();
  return activateSoundscape(id);
}

/* -------------------------------------------- */
/*  Live levels                                 */
/* -------------------------------------------- */

const flushLevels = foundry.utils.debounce(() => {
  if (pendingLevels) return writeState({});
}, 250);

/** Live layer level for the active mix (does not change the saved soundscape). */
export function setLayerLevel(layerId, level) {
  requireGM();
  pendingLevels = { ...pendingLevels, mix: { ...pendingLevels?.mix, [layerId]: Math.max(0, Math.min(1, Number(level))) } };
  flushLevels();
}

export function setMasterLevel(level) {
  requireGM();
  pendingLevels = { ...pendingLevels, master: Math.max(0, Math.min(1, Number(level))) };
  flushLevels();
}

/** Write the live levels back into the soundscape so they become its defaults. */
export async function saveMixAsDefault() {
  const state = stateWithLevels();
  const scape = getSoundscape(state.id);
  if (!scape) return;
  for (const layer of scape.layers) {
    if (layer.id in state.mix) layer.volume = state.mix[layer.id];
  }
  await saveSoundscape(scape);
  const mix = Object.fromEntries(Object.entries(state.mix).filter(([id]) => !scape.layers.some((l) => l.id === id)));
  await writeState({ mix });
}

/* -------------------------------------------- */
/*  Scenes, combat, favourites, learning        */
/* -------------------------------------------- */

export async function linkScene(scene, id) {
  requireGM();
  if (!scene) return;
  if (!id || scene.getFlag(MODULE_ID, 'soundscape') === id) return scene.unsetFlag(MODULE_ID, 'soundscape');
  return scene.setFlag(MODULE_ID, 'soundscape', id);
}

export async function setCombatSoundscape(id) {
  requireGM();
  const current = getSetting(SETTINGS.combatSoundscape);
  return setSetting(SETTINGS.combatSoundscape, current === id ? '' : id);
}

export function isFavorite(uuid) {
  return getSetting(SETTINGS.favorites).includes(uuid);
}

export async function toggleFavorite(uuid) {
  requireGM();
  const list = getSetting(SETTINGS.favorites);
  const next = list.includes(uuid) ? list.filter((u) => u !== uuid) : [...list, uuid];
  return setSetting(SETTINGS.favorites, next);
}

/** Remember what was played on the active scene, so the director ranks it higher next time. */
export async function rememberPlay(uuid) {
  if (!getSetting(SETTINGS.learnHistory)) return;
  const scene = game.scenes.active ?? canvas?.scene;
  if (!scene || !uuid) return;
  await setSetting(SETTINGS.history, recordPlay(getSetting(SETTINGS.history), scene.id, uuid));
}

export function sceneHistory(sceneId) {
  return getSetting(SETTINGS.history)?.[sceneId] ?? {};
}

/** Play a sound effect once for everyone. */
export async function fireEffect(uuid, { creature = false } = {}) {
  // A bare file (an actor's own sound) plays as it is.
  const item = getItem(uuid) ?? (isAudioPath(uuid) ? { path: uuid, volume: 0.8 } : null);
  if (!item) return;
  if (item.source === 'syrinscape') return syr.fireElement(item);
  if (item.source === 'mgs') return fireMgs(uuid);
  const own = item.volume ?? 0.8;
  const volume = creature ? await creatureVolume(item.path, { own }) : own;
  foundry.audio.AudioHelper.play({ src: item.path, volume, channel: 'environment' }, true);
}

/** Start or stop a Syrinscape mood. */
export async function toggleMood(uuid) {
  requireGM();
  const item = getItem(uuid);
  if (!item || item.kind !== 'mood') return;
  const wasLive = syr.isSyrinscapeLive(item.sid);
  await syr.toggleMood(item);
  if (!wasLive) await rememberPlay(uuid);
}

export { getLibrary };

/* -------------------------------------------- */
/*  Combat music                                */
/* -------------------------------------------- */

/** The playlist chosen as combat music, if it still exists. */
export function combatPlaylist() {
  const id = getSetting(SETTINGS.combatPlaylist);
  return id ? (game.playlists.get(id) ?? null) : null;
}

/** Start the combat playlist, fading out whatever music plays now. */
export async function playCombatPlaylist(playlist = combatPlaylist()) {
  requireGM();
  if (!playlist || playlist.playing) return;
  await syr.stopMusicElement();
  noteReason({ playlist: playlist.id }, { by: 'combatPlaylist', name: playlist.name });
  await playPlaylist(playlist, { exclusive: true, transition: transitionFor('combatPlaylist') });
}

/** Choose the combat playlist ('' lets the director pick). During a fight the new choice starts at once. */
export async function setCombatPlaylist(id) {
  requireGM();
  await setSetting(SETTINGS.combatPlaylist, id || '');
  if (id && getActiveState().combat) await playCombatPlaylist(game.playlists.get(id));
}

/** Make every soundscape's parts match: layers are ambience, effects are short one-shots. */
export function tidySoundscape(scape) {
  const effects = splitLongEffects(scape, isLongSound);
  const music = fixMusicLayers(effects.scape, isMusicSound);
  const syrMusic = fixSyrinscapeMusic(music.scape, isSyrinscapeMusic);
  return { scape: syrMusic.scape, moved: effects.moved, musicOff: music.changed + syrMusic.changed };
}

/** Is this Syrinscape element music (by the library, or the full catalog when genres hide it)? */
export function isSyrinscapeMusic(sid) {
  return getItem(`syrinscape:${sid}`)?.kind === 'music' || syr.isMusicElement(sid);
}

/**
 * One-time fixes to saved soundscapes, run by the active GM on load.
 * 2: loops filed as spot effects become switched-off layers; music among the layers is switched off.
 */
const DATA_VERSION = 3;

export async function upgradeSoundscapes() {
  if (getSetting(SETTINGS.dataVersion) >= DATA_VERSION) return;
  // 3: Syrinscape music among the layers moves to the music slot; that needs the catalog.
  if (syr.syrinscapeEnabled()) await syr.loadCatalog().catch(() => null);
  if (syr.syrinscapeEnabled() && !syr.catalogInfo().count) return;
  let moved = 0;
  let musicOff = 0;
  const list = getSoundscapes().map((scape) => {
    const result = tidySoundscape(scape);
    moved += result.moved;
    musicOff += result.musicOff;
    return result.scape;
  });
  if (moved || musicOff) {
    await setSetting(SETTINGS.soundscapes, list);
    console.log(`${MODULE_ID} | soundscapes tidied: ${moved} loops moved out of effects, ${musicOff} music layers switched off`);
  }
  await setSetting(SETTINGS.dataVersion, DATA_VERSION);
}

/* -------------------------------------------- */
/*  Soundscapes the director builds             */
/* -------------------------------------------- */

const BIOME_ICONS = {
  forest: 'fa-solid fa-tree', swamp: 'fa-solid fa-frog', plains: 'fa-solid fa-wheat-awn', hills: 'fa-solid fa-mountain-sun',
  mountain: 'fa-solid fa-mountain', cave: 'fa-solid fa-dungeon', dungeon: 'fa-solid fa-dungeon', ruins: 'fa-solid fa-landmark',
  city: 'fa-solid fa-city', village: 'fa-solid fa-house-chimney', tavern: 'fa-solid fa-beer-mug-empty', castle: 'fa-solid fa-chess-rook',
  temple: 'fa-solid fa-place-of-worship', water: 'fa-solid fa-water', camp: 'fa-solid fa-campground', desert: 'fa-solid fa-sun',
  fey: 'fa-solid fa-hat-wizard', interior: 'fa-solid fa-house',
};

/** The word lists that link a system's creature types and traits to the names sounds go by. */
export const creatureKin = () => mergeKin(getSetting(SETTINGS.creatureKin));

/**
 * The creatures on a scene that players can see, as names and whatever their system calls their
 * type or traits. Hidden tokens stay out, so a sound never gives an ambush away.
 */
export function sceneCreatures(scene, { hidden = false, only = null } = {}) {
  const byName = new Map();
  for (const token of scene?.tokens ?? []) {
    const actor = token.actor;
    if (!actor || actor.hasPlayerOwner) continue;
    if (token.hidden && !hidden) continue;
    if (only && !only.has(token.id)) continue;
    if (['loot', 'vehicle', 'party', 'army', 'hazard', 'group'].includes(actor.type)) continue;
    const name = actor.name ?? token.name ?? '';
    const had = byName.get(name);
    // Hidden only while every token of that creature is.
    if (had) had.hidden &&= token.hidden;
    else byName.set(name, { name, traits: systemTraits(actor.system ?? {}), hidden: !!token.hidden });
  }
  // Creatures the players can see first.
  return [...byName.values()].sort((a, b) => Number(a.hidden) - Number(b.hidden));
}

/** Tokens on this scene that are in a started fight's initiative. */
export function fightTokenIds(scene) {
  const ids = new Set();
  for (const combat of game.combats ?? []) {
    if (!combat.started) continue;
    for (const c of combat.combatants) if (c.tokenId && c.sceneId === scene?.id) ids.add(c.tokenId);
  }
  return ids;
}

/** Spot effects for the creatures on the scene, not already among `scape`'s. */
export function creatureShotsFor(scene, scape = null, { limit = 3, fight = false } = {}) {
  if (!getSetting(SETTINGS.creatureEffects)) return [];
  const words = creatureWords(sceneCreatures(scene), creatureKin());
  const exclude = (scape?.oneShots ?? []).flatMap((o) => o.srcs);
  return suggestCreatureEffects(directorPool(), words, { limit, exclude, fight }).map((e) =>
    normalizeOneShot({ name: e.name, srcs: e.srcs, creature: e.creature, volume: 0.5, minDelay: 45, maxDelay: 140 }),
  );
}

/** The director's soundscape for this biome ("forest-night"), if it built one. */
export const biomeSoundscape = (key) => (key ? (getSoundscapes().find((s) => s.biome === key) ?? null) : null);

/**
 * Sounds for the GM to fire by hand: for the creatures selected on the canvas (hidden ones too,
 * the GM chose them), or else for every creature on the scene; in a fight, only those in it.
 * @returns {{focus: string|null, inFight: boolean, sounds: Array<{name: string, creature: string, uuids: string[], syrinscape: boolean}>}}
 */
export function creatureSoundsNow({ perCreature = 3, limit = 8 } = {}) {
  const scene = canvas?.scene ?? game.scenes.active ?? null;
  const picked = (canvas?.tokens?.controlled ?? [])
    .map((t) => t.document)
    .filter((t) => t.parent === scene && t.actor && !t.actor.hasPlayerOwner);
  const everyone = sceneCreatures(scene, { hidden: true });
  // In a fight, the creatures across the map only crowd the list. A fight with no foes added yet shows all.
  const fighting = !picked.length && getSetting(SETTINGS.creaturesInFight) ? sceneCreatures(scene, { hidden: true, only: fightTokenIds(scene) }) : [];
  const creatures = picked.length
    ? [...new Map(picked.map((t) => [t.actor.name, { name: t.actor.name, traits: systemTraits(t.actor.system ?? {}) }])).values()]
    : // The GM's own list: hidden creatures too (the soundscapes that play for everyone leave them out).
      fighting.length ? fighting : everyone;
  const fight = !!game.combats.find((c) => c.started && c.scene?.id === scene?.id);
  const kin = creatureKin();
  const sounds = [];
  const seen = new Set();
  // A selected creature's own sound (set on the actor with Monk's Sound Enhancements) comes first.
  for (const token of picked) {
    const own = actorOwnSound(token.actor);
    if (!own || seen.has(own)) continue;
    seen.add(own);
    sounds.push({ name: game.i18n.localize('SOUNDER.Mini.OwnSound'), creature: token.actor.name, uuids: [own], syrinscape: false });
  }
  for (const creature of creatures) {
    const words = creatureWords([creature], kin);
    const each = picked.length ? perCreature * 2 : perCreature;
    for (const s of suggestCreatureEffects(getLibrary(), words, { limit: each, fight })) {
      const key = s.uuids.join();
      if (seen.has(key)) continue;
      seen.add(key);
      sounds.push({ name: s.name, creature: creature.name, uuids: s.uuids, syrinscape: s.source === 'syrinscape' });
    }
  }
  return {
    focus: picked.length ? [...new Set(picked.map((t) => t.actor.name))].join(', ') : null,
    inFight: fighting.length > 0,
    count: creatures.length,
    creatures: creatures.map((c) => c.name),
    hidden: creatures.filter((c) => c.hidden).map((c) => c.name),
    sounds: sounds.slice(0, picked.length ? limit + 4 : limit),
  };
}

/** An actor's own sound file, as Monk's Sound Enhancements stores it. */
function actorOwnSound(actor) {
  const path = actor?.flags?.['monks-sound-enhancements']?.['sound-effect'];
  return isAudioPath(path) ? path : null;
}

/** Swap the creature effects of a director soundscape for the creatures on this scene now. */
async function refreshCreatures(scape, scene) {
  if (!getSetting(SETTINGS.creatureEffects)) return scape;
  const words = creatureWords(sceneCreatures(scene), creatureKin());
  const kept = scape.oneShots.filter((o) => !o.creature || words.has(o.creature));
  const base = { ...scape, oneShots: kept };
  const have = new Set(kept.filter((o) => o.creature).map((o) => o.creature));
  const added = creatureShotsFor(scene, base).filter((o) => !have.has(o.creature));
  if (kept.length === scape.oneShots.length && !added.length) return scape;
  return saveSoundscape({ ...base, oneShots: [...kept, ...added] });
}

/**
 * What the director's build button offers for the scene: its biome soundscape (built or not yet).
 * Null when building is off, the director is off, or the scene has its own soundscape.
 */
export function sceneBuildInfo(state = getActiveState()) {
  if (!game.user.isGM || !getSetting(SETTINGS.directorBuilds)) return null;
  if (getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.off) return null;
  const context = currentContext();
  if (context.scene?.getFlag(MODULE_ID, 'soundscape')) return null;
  const biome = biomeOf(context);
  if (!biome) return null;
  const scape = biomeSoundscape(biome.key);
  const name = scape?.name ?? biome.tags.map((t) => game.i18n.localize(`SOUNDER.Tag.${t}`)).join(' · ');
  const active = !!scape && state.id === scape.id;
  return {
    name,
    exists: !!scape,
    active,
    icon: scape ? 'fa-play' : 'fa-hammer',
    label: game.i18n.localize(scape ? 'SOUNDER.Build.Play' : 'SOUNDER.Build.Build'),
    tip: game.i18n.format(scape ? 'SOUNDER.Build.PlayHint' : 'SOUNDER.Build.BuildHint', { name }),
  };
}

/** Run the build button, telling the GM what happened. */
export async function buildSceneSoundscapeFromUI() {
  const { scape, built, reason } = await buildSceneSoundscape();
  if (!scape) return ui.notifications.warn(game.i18n.localize(`SOUNDER.Build.${reason === 'noPlace' ? 'NoPlace' : 'Nothing'}`));
  if (built) ui.notifications.info(game.i18n.format('SOUNDER.Build.Built', { name: scape.name, shots: scape.oneShots.length, layers: scape.layers.length + scape.syrinscape.layers.length }));
  return scape;
}

/** Playing the director's soundscape for this scene's biome: bring its creature sounds up to date. */
export async function refreshSceneCreatures() {
  const context = currentContext();
  const scape = getSoundscape(getActiveState().id);
  if (!scape?.biome || scape.biome !== biomeOf(context)?.key) return;
  await refreshCreatures(scape, context.scene);
}

/**
 * Build (or reuse) the director's soundscape for the scene's biome and play it: fitting music,
 * up to two ambience layers, spot effects for the place and for the creatures on the scene.
 * The GM can edit it like any other; the director then keeps using their version.
 * @returns {Promise<{scape: object|null, built: boolean, reason?: string}>}
 */
export async function buildSceneSoundscape({ play = true } = {}) {
  requireGM();
  const context = currentContext();
  const biome = biomeOf(context);
  if (!biome) return { scape: null, built: false, reason: 'noPlace' };
  let scape = biomeSoundscape(biome.key);
  let built = false;
  if (scape) {
    scape = await refreshCreatures(scape, context.scene);
  } else {
    // A soundscape for the place, not this fight or this moment's tension: build it as if peaceful.
    const tags = new Map(context.tags);
    tags.delete('combat');
    tags.delete('boss');
    const calm = { ...context, tags, combat: false, tension: 0 };
    const history = context.scene ? sceneHistory(context.scene.id) : {};
    const mix = suggestMix(directorPool(), calm, { history });
    const ambience = mix.ambience.map((a) => a.item);
    const draft = normalizeSoundscape({
      name: biome.tags.map((t) => game.i18n.localize(`SOUNDER.Tag.${t}`)).join(' · '),
      icon: BIOME_ICONS[biome.tags[0]] ?? 'fa-solid fa-wand-magic-sparkles',
      biome: biome.key,
      tags: biome.tags,
      music: { playlistId: null, trackUuid: mix.music?.item.uuid ?? null },
      layers: ambience.filter((i) => i.source !== 'syrinscape').map(layerFromItem),
      syrinscape: {
        mood: null,
        layers: ambience.filter((i) => i.source === 'syrinscape' && !isSyrinscapeMusic(i.sid)).map((i) => ({ sid: i.sid, name: i.name })),
      },
    });
    draft.oneShots = [...spotEffectsFor(draft, 4), ...creatureShotsFor(context.scene, draft)];
    const empty = !draft.music.trackUuid && !draft.layers.length && !draft.syrinscape.layers.length && !draft.oneShots.length;
    if (empty) return { scape: null, built: false, reason: 'nothing' };
    scape = await saveSoundscape(draft);
    built = true;
  }
  if (play && getActiveState().id !== scape.id) await playBiomeSoundscape(scape, context);
  return { scape, built };
}

/** Start a soundscape the director built, without anything in it the GM has since ruled out. */
async function playBiomeSoundscape(scape, context) {
  const banned = bannedNow();
  const music = getItem(scape.music.trackUuid);
  const skipMusic = !!music && banned.has(banKey(music));
  await activateSoundscape(scape.id, { leaveOut: banned, skipMusic, by: 'biome' });
  if (!skipMusic) return;
  // Its music is out: the best other fit plays, and the soundscape itself stays as saved.
  const history = context.scene ? sceneHistory(context.scene.id) : {};
  const next = rank(directorPool(), context, { kind: 'music', history, limit: 1, minScore: 1 })[0];
  if (!next) return stopMusic();
  const played = await playMusic(next.item.uuid, { why: directorWhy('biome', next.item.uuid) });
  if (played && !isSyrinscapeUuid(next.item.uuid) && getSetting(SETTINGS.directorContinues)) watchEnding(played.uuid);
}
