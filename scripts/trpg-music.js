import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';
import { tagTrack } from './tagger.js';

/**
 * Tabletop RPG Music: its packs (Patreon, Marketplace, the free module) come with the composer's
 * own tags for every track (Setting, Type, Timbre, Scene, Mood), read by the free
 * "Tabletop RPG Music - Filter & Importer" module. Sounder reads the same data and tags the
 * packs' tracks with it, wherever they sit: a world playlist or a compendium.
 *
 * Data: the importer's catalogue (modules/tabletop-rpg-music-filter/data/catalogue.json) and each
 * pack's own tracks file, named by a `tabletop-rpg-music-filter` flag in its module.json.
 */

const FILTER = 'tabletop-rpg-music-filter';
const CATALOGUE = `modules/${FILTER}/data/catalogue.json`;

/** normalized title or file name → the composer's tag words, and → the track's title */
let tagsByKey = new Map();
let titlesByKey = new Map();

/** Titles and file names compare as lowercase letters and digits ("Oracle's Curse" = OraclesCurse.ogg). */
export const trpgKey = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** A file of a Tabletop RPG Music pack: in one of its module folders, or on its CDN. */
export function isTrpgPath(path) {
  let p = String(path ?? '');
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep as is */
  }
  return /(^|\/)modules\/tabletop-rpg-music[^/]*\//i.test(p) || /(^|\/\/)cdn\.tabletoprpgmusic\.com\//i.test(p);
}

/** Tag words from an entry's tags, whether grouped by category, a list, or one string. */
export function tagWords(tags) {
  if (!tags) return [];
  if (typeof tags === 'string') return [tags];
  if (Array.isArray(tags)) return tags.flatMap(tagWords);
  if (typeof tags === 'object') return Object.values(tags).flatMap(tagWords);
  return [];
}

const fileKey = (file) => trpgKey(String(file ?? '').split(/[\\/]/).at(-1)?.replace(/\.[a-z0-9]+$/i, ''));

/** Index entries (catalogue or tracks file) by their title and file names. Later words add up. */
export function indexEntries(entries, index = new Map()) {
  for (const entry of Array.isArray(entries) ? entries : []) {
    const words = tagWords(entry?.tags).filter(Boolean);
    if (!words.length) continue;
    const keys = [trpgKey(entry.title), fileKey(entry.file), fileKey(entry.loopFile)].filter(Boolean);
    for (const key of keys) index.set(key, [...new Set([...(index.get(key) ?? []), ...words])]);
  }
  return index;
}

/** Index entries' titles by their file names, for files listed from a folder. */
export function indexTitles(entries, index = new Map()) {
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry?.title) continue;
    for (const key of [fileKey(entry.file), fileKey(entry.loopFile), trpgKey(entry.title)].filter(Boolean)) if (!index.has(key)) index.set(key, String(entry.title));
  }
  return index;
}

/** The tag words for a pack file, by its file name, its name without "loop", or the sound's name. */
export function wordsFor(index, path, name) {
  if (!index.size || !isTrpgPath(path)) return [];
  const file = fileKey(path);
  for (const key of [file, file.replace(/loop(ing)?$/, ''), trpgKey(name), trpgKey(name).replace(/loop(ing)?$/, '')]) {
    if (key && index.has(key)) return index.get(key);
  }
  return [];
}

async function readJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** Read the importer's catalogue and every installed pack's tracks file, enabled or not. */
export async function loadTrpg() {
  tagsByKey = new Map();
  titlesByKey = new Map();
  if (!getSetting(SETTINGS.trpgMusic)) return;
  const index = new Map();
  const titles = new Map();
  if (game.modules.get(FILTER)) {
    try {
      const catalogue = await readJson(CATALOGUE);
      const entries = Array.isArray(catalogue) ? catalogue : catalogue?.tracks;
      indexEntries(entries, index);
      indexTitles(entries, titles);
    } catch (err) {
      console.warn(`${MODULE_ID} | Tabletop RPG Music catalogue unavailable`, err);
    }
  }
  for (const mod of game.modules) {
    const cfg = mod.flags?.[FILTER];
    if (!cfg?.tracks) continue;
    try {
      const data = await readJson(`modules/${mod.id}/${String(cfg.tracks).replace(/^\/+/, '')}`);
      const entries = Array.isArray(data) ? data : data?.tracks;
      indexEntries(entries, index);
      indexTitles(entries, titles);
    } catch (err) {
      console.warn(`${MODULE_ID} | Tabletop RPG Music tracks of ${mod.id} unavailable`, err);
    }
  }
  tagsByKey = index;
  titlesByKey = titles;
}

/** The track's own title for a pack file listed from its folder ("AbovetheRuins.mp3" → "Above the Ruins"). */
export function trpgTitleFor(path) {
  if (!titlesByKey.size || !isTrpgPath(path)) return null;
  const file = fileKey(path);
  return titlesByKey.get(file) ?? titlesByKey.get(file.replace(/loop(ing)?$/, '')) ?? null;
}

/** The composer's words Sounder's tagger doesn't know, said the way it does. */
const ALIASES = {
  creepy: 'horror',
  haunting: 'haunted',
  brutal: 'grim',
  ethereal: 'arcane',
  festive: 'festival',
  fun: 'merry',
  underwater: 'water',
  voyage: 'sea journey',
  airship: 'journey',
  wilds: 'explore',
  planar: 'portal',
  mystical: 'magical',
  wondrous: 'magical',
  otherworldly: 'arcane',
  sombre: 'melancholy',
  somber: 'melancholy',
  sacred: 'shrine',
  regal: 'throne',
  rustic: 'village',
  // Their "epic" is grand, not a boss fight (bosses have their own Scene tag).
  epic: 'glory',
};

/** Sounder tags for the composer's tag words. */
export const tagsFromWords = (words) => [...tagTrack({ own: words.map((w) => ALIASES[String(w).toLowerCase()] ?? w) })];

/** The composer's Setting tags as Sounder's genres. Steampunk fits none of them, so it says nothing. */
const SETTING_GENRES = { fantasy: 'fantasy', 'science fiction': 'scifi', cyberpunk: 'scifi', modern: 'modern' };

/** Every genre the composer made a track for, or null when their tags name none. */
export function genresFromWords(words) {
  const genres = [...new Set(words.map((w) => SETTING_GENRES[String(w).toLowerCase()]).filter(Boolean))];
  return genres.length ? genres : null;
}

export const trpgGenresFor = (path, name) => genresFromWords(wordsFor(tagsByKey, path, name));

/** Sounder tags for a Tabletop RPG Music track, from the composer's own tags. */
export function trpgTagsFor(path, name) {
  const words = wordsFor(tagsByKey, path, name);
  return words.length ? tagsFromWords(words) : [];
}
