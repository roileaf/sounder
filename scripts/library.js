import { audioTagsFor, durationOf, hasMusic, heardIn, intensityOf, keyOf, tempoOf } from './audio-analysis.js';
import { compendiumRows } from './compendium-sounds.js';
import { LONG_SECONDS } from './constants.js';
import { contextTags } from './director.js';
import { dscrybLibraryItems } from './dscryb.js';
import { folderSoundItems } from './folder-sounds.js';
import { withIvanTags } from './ivan-duch.js';
import { mgsItems, mgsTagsFor } from './mgs.js';
import { banKey, bannedKeys } from './never-suggest.js';
import { SETTINGS, getSetting } from './settings.js';
import { syrinscapeItems } from './syrinscape.js';
import { classifyKind, genreOf, heardKind, systemGenre, tagTrack, withTagOverride } from './tagger.js';
import { tensionLevel } from './tension.js';
import { trpgGenresFor, trpgTagsFor, trpgTitleFor } from './trpg-music.js';

/**
 * Index of every playlist track in the world, tagged and classified.
 * Built lazily and rebuilt when playlists change.
 */

let cache = null;
let byUuid = null;
let kindsByPath = null;
let version = 0;

export function invalidateLibrary() {
  cache = null;
  byUuid = null;
  kindsByPath = null;
  version += 1;
}

/** Bumps whenever the library is rebuilt, so callers can cache work derived from it. */
export const libraryVersion = () => version;

/** What the director may pick changed, though the sounds themselves didn't: only that work is stale. */
export function poolChanged() {
  version += 1;
}

function folderChain(doc) {
  const names = [];
  let folder = doc?.folder;
  while (folder) {
    names.push(folder.name);
    folder = folder.folder;
  }
  return names;
}

/** The title of the module whose folder holds a file ("modules/<id>/..."), if any. */
function moduleOf(path) {
  const id = /^modules\/([^/]+)\//.exec(String(path ?? ''))?.[1];
  if (!id || id === 'sounder') return null;
  return game.modules.get(id)?.title ?? null;
}

export function getLibrary() {
  if (cache) return cache;
  const items = [];
  for (const playlist of game.playlists) {
    const folders = folderChain(playlist);
    const soundboard = playlist.mode === CONST.PLAYLIST_MODES.DISABLED;
    for (const sound of playlist.sounds) {
      if (!sound.path) continue;
      const channel = sound.channel || playlist.channel || 'music';
      const segments = decodeURIComponent(sound.path).split('/');
      const fileName = segments.at(-1).replace(/\.[a-z0-9]+$/i, '');
      const dirs = segments.slice(-4, -1);
      const kind = classifyKind({
        path: sound.path,
        name: sound.name,
        playlistName: playlist.name,
        channel,
        repeat: sound.repeat,
        soundboard,
      });
      const tags = [
        ...new Set([
          ...tagTrack({ own: [sound.name, fileName, playlist.name, sound.description ?? ''], folders: [...folders, ...dirs] }),
          // MGS tracks carry the catalogue's keywords and moods.
          ...mgsTagsFor(sound),
          // Tabletop RPG Music tracks carry the composer's own tags.
          ...trpgTagsFor(sound.path, sound.name),
        ]),
      ];
      items.push({
        uuid: sound.uuid,
        id: sound.id,
        name: sound.name,
        playlistId: playlist.id,
        playlistName: playlist.name,
        path: sound.path,
        kind,
        tags,
        repeat: sound.repeat,
        volume: sound.volume,
        // A track imported from a module also counts under that module in the sources menu.
        module: moduleOf(sound.path),
        search: `${sound.name} ${playlist.name} ${folders.join(' ')} ${tags.join(' ')} ${kind}`.toLowerCase(),
      });
    }
  }
  // Tracks in compendium playlists (content modules), unless the world has the same file already.
  const known = new Set(items.map((i) => i.path));
  for (const row of compendiumRows()) {
    if (known.has(row.path)) continue;
    known.add(row.path);
    const segments = decodeURIComponent(row.path).split('/');
    const fileName = segments.at(-1).replace(/\.[a-z0-9]+$/i, '');
    const dirs = segments.slice(-4, -1);
    const kind = classifyKind({ path: row.path, name: row.name, playlistName: row.playlistName, channel: row.channel, repeat: row.repeat, soundboard: row.soundboard });
    const tags = [
      ...new Set([
        ...tagTrack({ own: [row.name, fileName, row.playlistName, row.description], folders: [row.packTitle, row.source, ...dirs] }),
        ...trpgTagsFor(row.path, row.name),
      ]),
    ];
    items.push({
      uuid: row.uuid,
      id: row.id,
      name: row.name,
      playlistId: null,
      playlistName: row.playlistName,
      path: row.path,
      kind,
      tags,
      repeat: row.repeat,
      volume: row.volume,
      source: 'compendium',
      origin: row.source || row.packTitle,
      packTitle: row.packTitle,
      search: `${row.name} ${row.playlistName} ${row.packTitle} ${row.source} ${tags.join(' ')} ${kind}`.toLowerCase(),
    });
  }
  // Files in sound modules' folders, unless a playlist already holds them.
  for (const item of [...folderSoundItems(), ...dscrybLibraryItems()]) {
    if (known.has(item.path)) continue;
    known.add(item.path);
    // Tabletop RPG Music files listed from a pack's folder get their title and the composer's tags.
    const title = trpgTitleFor(item.path);
    const extra = trpgTagsFor(item.path, title ?? item.name).filter((t) => !item.tags.includes(t));
    items.push({
      ...item,
      name: title ?? item.name,
      tags: [...item.tags, ...extra],
      search: extra.length || title ? `${title ?? ''} ${item.search} ${extra.join(' ')}`.trim() : item.search,
    });
  }
  // How a track sounds (when Sounder has listened to it) adds mood tags to music and gives every
  // file its real length.
  for (const item of items) {
    // dScryb gives its tracks' lengths; Sounder's own measurement wins when it has one.
    item.duration = durationOf(item.path) ?? item.duration ?? null;
    item.key = keyOf(item.path);
    // dScryb says itself what each of its tracks is.
    const kind = item.source === 'dscryb' ? item.kind : heardKind(item, heardIn(item.path));
    if (kind !== item.kind) {
      item.kind = kind;
      item.search = item.search.replace(/ music$/, ` ${kind}`);
    }
    if (item.kind === 'ambience' && getSetting(SETTINGS.ambienceMusicCheck) && hasMusic(item.path)) {
      item.hasMusic = true;
      item.search += ' music';
    }
    if (item.kind !== 'music') continue;
    item.intensity = getSetting(SETTINGS.directorIntensity) ? intensityOf(item.path) : null;
    item.tempo = getSetting(SETTINGS.tempoMatch) ? tempoOf(item.path) : 0;
    const heard = audioTagsFor(item.path, item.tags).filter((t) => !item.tags.includes(t));
    if (!heard.length) continue;
    item.heardTags = heard;
    item.tags = [...item.tags, ...heard];
    item.search += ` ${heard.join(' ')}`;
  }
  const overrides = getSetting(SETTINGS.tagOverrides) ?? {};
  cache = [...items, ...syrinscapeItems(), ...mgsItems()].map((item) => {
    // Ivan Duch's own tags join first, so a GM's hand-picked tags still replace them.
    const tagged = withTagOverride(withIvanTags(item), overrides);
    tagged.genre = trackGenre(tagged);
    return tagged;
  });
  return cache;
}

/** Syrinscape files its sounds under a genre, Ivan Duch tags his; other tracks get theirs from their words. */
const SYRINSCAPE_GENRES = { 'sci-fi': 'scifi', 'general-fantasy': 'fantasy', pathfinder: 'fantasy', 'dungeons-and-dragons': 'fantasy' };

/** One genre, a list of them (a track made for several), or null when nothing says. */
function trackGenre(item) {
  if (item.source === 'syrinscape' && SYRINSCAPE_GENRES[item.subcategory]) return SYRINSCAPE_GENRES[item.subcategory];
  if (item.genreHint) return item.genreHint;
  // A telling name wins over the composer's list: "Galactic Valor" is no fantasy track.
  return genreOf(item.search, item.path ?? '') ?? trpgGenresFor(item.path, item.name);
}

/**
 * The genre the director keeps to: the GM's pick, or a guess from the game system. Null lets
 * every genre in (the setting is off, or the system says nothing).
 */
export function gameGenre() {
  const choice = getSetting(SETTINGS.genre);
  if (choice === 'off') return null;
  if (choice && choice !== 'auto') return choice;
  return systemGenre(game.system?.id);
}

/** What the GM told the director never to pick, everywhere or on the scene everyone is on. */
export function bannedNow() {
  if (!getSetting(SETTINGS.neverSuggestButton)) return new Set();
  return bannedKeys(getSetting(SETTINGS.neverSuggest), (game.scenes.active ?? canvas?.scene)?.id ?? null);
}

/** What the director may pick from: everything but Syrinscape when it is kept out of it, and what the GM ruled out. */
export function directorPool() {
  const all = getLibrary();
  const banned = bannedNow();
  const syrinscape = getSetting(SETTINGS.syrinscapeInDirector);
  if (syrinscape && !banned.size) return all;
  return all.filter((i) => (syrinscape || i.source !== 'syrinscape') && !banned.has(banKey(i)));
}

export function getItem(uuid) {
  if (!uuid) return null;
  byUuid ??= new Map(getLibrary().map((i) => [i.uuid, i]));
  return byUuid.get(uuid) ?? null;
}

/** The situation the director reasons about: the scene everyone is on, combat, darkness. */
export function currentContext({ extraTags = [] } = {}) {
  const scene = game.scenes.active ?? canvas?.scene ?? null;
  const combat = game.combats.find((c) => c.started && (!c.scene || c.scene.id === scene?.id));
  return {
    scene,
    // The key of the music playing now, so the next track can follow it smoothly.
    key: playingMusic((item) => item.key >= 0)?.key ?? -1,
    // How tense the GM wants it (0: as the scene has it).
    tension: getSetting(SETTINGS.tensionDial) ? tensionLevel(getSetting(SETTINGS.tension)) : 0,
    // And its tempo.
    tempo: playingMusic((item) => item.tempo > 0)?.tempo ?? 0,
    ...contextTags({
      sceneName: scene?.name ?? '',
      folderNames: folderChain(scene),
      backgroundSrc: scene?.background?.src ?? '',
      playlistName: scene?.playlist?.name ?? '',
      playlistId: scene?.playlist?.id ?? null,
      darkness: scene?.environment?.darknessLevel ?? scene?.darkness ?? 0,
      weather: scene?.weather ?? '',
      inCombat: !!combat,
      extraTags,
      genre: gameGenre(),
    }),
  };
}

/** The first playing music track the library knows that passes the test. */
function playingMusic(test) {
  for (const playlist of game.playlists?.playing ?? []) {
    for (const sound of playlist.sounds) {
      if (!sound.playing) continue;
      const item = getItem(sound.uuid);
      if (item?.kind === 'music' && test(item)) return item;
    }
  }
  return null;
}

/**
 * Is this file (or Syrinscape element) a loop rather than a short effect? True when the library
 * knows it only as ambience or music; a file it has never seen counts as short.
 */
/** Is this file known to the library only as music? */
export function isMusicSound(src) {
  if (!src || src.startsWith('syrinscape:')) return getItem(src)?.kind === 'music';
  const kinds = pathKinds().get(src);
  return !!kinds && [...kinds].every((k) => k === 'music');
}

function pathKinds() {
  if (!kindsByPath) {
    kindsByPath = new Map();
    for (const item of getLibrary()) {
      if (!item.path) continue;
      if (!kindsByPath.has(item.path)) kindsByPath.set(item.path, new Set());
      kindsByPath.get(item.path).add(item.kind);
    }
  }
  return kindsByPath;
}

export function isLongSound(src) {
  if (!src) return false;
  if (src.startsWith('syrinscape:')) {
    const kind = getItem(src)?.kind;
    return kind === 'ambience' || kind === 'music';
  }
  // Its measured length decides when Sounder has listened to it.
  const seconds = durationOf(src);
  if (seconds > 0) return seconds >= LONG_SECONDS;
  const kinds = pathKinds().get(src);
  return !!kinds && [...kinds].every((k) => k === 'ambience' || k === 'music');
}
