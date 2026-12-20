import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';
import { tagTrack } from './tagger.js';

/**
 * Ivan Duch's music packs ship the composer's own tags for every track in a manifest.json next to
 * module.json: { tracks: [{ slug, title, moods[], locations[], actions[], themes[], factions[], genres[] }] }.
 * Files are named after the slug, with extras for other cuts: "into-the-nebulae-mood-loop.ogg".
 */

/** The composer's words Sounder's tagger doesn't know, said the way it does. */
const ALIASES = {
  // Moods
  happy: 'merry',
  hopeful: 'bold',
  upbeat: 'merry',
  love: 'gentle',
  chase: 'danger',
  action: 'battle',
  // Their "epic" is grand, not a boss fight.
  epic: 'glory',
  // Locations
  court: 'throne',
  hell: 'demon',
  lair: 'cave',
  steppes: 'grassland',
  underwater: 'water',
  laboratory: 'interior',
  academy: 'interior',
  shop: 'market',
  cemetery: 'haunted',
  undefined: '',
  // Actions
  pursuit: 'danger',
  downtime: 'rest',
  socializing: '',
  shopping: 'market',
  ritual: 'shrine',
  'magical event': 'magical',
  researching: 'library',
  'heroic deed': 'heroic',
  crafting: 'forge',
  // Themes
  gothic: 'haunted',
  hells: 'demon',
  feywild: 'faerie',
  pirates: 'sea',
};

/** Words that make a track sci-fi in Ivan's tags. */
const SCIFI = ['sci-fi', 'outer space'];

/** slug → entry, longest slug first so "into-the-nebulae-mood" beats "into-the-nebulae". */
let entries = [];
const byPath = new Map();

/** Is this a file of one of Ivan Duch's pack modules? */
export const isIvanPath = (path) => /(^|\/)modules\/ivan-duch[^/]*\//i.test(String(path ?? ''));

const words = (list) => (Array.isArray(list) ? list.map((w) => String(w).toLowerCase().trim()).filter(Boolean) : []);

/**
 * A list of places or activities only says something when it's short: "desert, forest, mountains,
 * …" means the track fits anywhere, and tagging it with all of them would put it in every scene.
 */
const SPECIFIC = 3;
const specific = (list) => {
  const w = words(list).filter((x) => x !== 'undefined');
  return w.length <= SPECIFIC ? w : [];
};

/** What Sounder takes from one manifest entry: its tags, its extra search words, and its genre. */
export function entryInfo(entry) {
  const tagWords = [...words(entry.moods), ...specific(entry.locations), ...specific(entry.actions), ...words(entry.themes)];
  const tags = [...tagTrack({ own: tagWords.map((w) => ALIASES[w] ?? w).filter(Boolean) })];
  const all = [...words(entry.moods), ...words(entry.locations), ...words(entry.actions), ...words(entry.themes), ...words(entry.factions), ...words(entry.genres)];
  const scifi = all.some((w) => SCIFI.includes(w));
  return { tags, search: [...new Set(all)].join(' '), genre: scifi ? 'scifi' : null };
}

/** Index a manifest's tracks, longest slug first. */
export function indexManifest(tracks, into = []) {
  for (const entry of Array.isArray(tracks) ? tracks : []) {
    if (!entry?.slug) continue;
    into.push({ slug: String(entry.slug).toLowerCase(), info: entryInfo(entry) });
  }
  return into.sort((a, b) => b.slug.length - a.slug.length);
}

/** A title or file name the way Ivan writes slugs: "Lorim's Hill - Loop" → "lorims-hill-loop". */
export const slugify = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** The manifest entry for a pack file: its slug, or its slug with a cut's suffix ("-loop", "-mood-loop"). */
export function entryFor(index, path) {
  let file = String(path ?? '').split('/').at(-1) ?? '';
  try {
    file = decodeURIComponent(file);
  } catch {
    /* keep as is */
  }
  file = slugify(file.replace(/\.[a-z0-9]+$/i, ''));
  return index.find((e) => file === e.slug || file.startsWith(`${e.slug}-`))?.info ?? null;
}

/** The composer's tags, search words and genre for a file, or null for a file of no Ivan Duch pack. */
export function ivanInfoFor(path) {
  if (!entries.length || !isIvanPath(path)) return null;
  if (!byPath.has(path)) byPath.set(path, entryFor(entries, path));
  return byPath.get(path);
}

/** A library item with the composer's tags added, its search words and genre. */
export function withIvanTags(item) {
  const info = ivanInfoFor(item.path);
  if (!info) return item;
  const extra = info.tags.filter((t) => !item.tags.includes(t));
  return {
    ...item,
    tags: [...item.tags, ...extra],
    search: `${item.search} ${info.search} ${extra.join(' ')}`.trim(),
    ...(info.genre ? { genreHint: info.genre } : {}),
  };
}

/** Read the manifest of every installed Ivan Duch pack, enabled or not. */
export async function loadIvanDuch() {
  entries = [];
  byPath.clear();
  if (!getSetting(SETTINGS.ivanDuchTags)) return;
  const index = [];
  for (const mod of game.modules) {
    if (!/^ivan-duch/i.test(mod.id)) continue;
    try {
      const res = await fetch(`modules/${mod.id}/manifest.json`);
      if (!res.ok) continue;
      const data = await res.json();
      indexManifest(data?.tracks, index);
    } catch (err) {
      console.warn(`${MODULE_ID} | Ivan Duch tags of ${mod.id} unavailable`, err);
    }
  }
  entries = index;
}
