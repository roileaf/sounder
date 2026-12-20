import { isLongSound, isMusicSound } from './library.js';
import { fixMusicLayers, normalizeSoundscape, splitLongEffects } from './model.js';

/**
 * Bring Playlist Plus soundscapes into Sounder, and put Sounder play buttons in the journals
 * next to the playlist links they belong to.
 *
 * The pure parts (convert, match, link) take plain data and lookups so they can be tested;
 * the Foundry parts at the bottom read the world and write it.
 */

const HEX = /(\d{1,2}\.\d{1,2})/;
const hexOf = (text) => String(text ?? '').match(HEX)?.[1] ?? null;
const simple = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();

/** Icons by the first tag that has one. */
const ICONS = [
  ['swamp', 'fa-solid fa-frog'],
  ['cave', 'fa-solid fa-mountain'],
  ['dungeon', 'fa-solid fa-dungeon'],
  ['ruins', 'fa-solid fa-landmark'],
  ['castle', 'fa-solid fa-chess-rook'],
  ['tavern', 'fa-solid fa-mug-hot'],
  ['city', 'fa-solid fa-city'],
  ['village', 'fa-solid fa-house-chimney'],
  ['temple', 'fa-solid fa-place-of-worship'],
  ['water', 'fa-solid fa-water'],
  ['snow', 'fa-solid fa-snowflake'],
  ['mountain', 'fa-solid fa-mountain-sun'],
  ['camp', 'fa-solid fa-campground'],
  ['fire', 'fa-solid fa-fire'],
  ['rain', 'fa-solid fa-cloud-rain'],
  ['night', 'fa-solid fa-moon'],
  ['forest', 'fa-solid fa-tree'],
];

/**
 * One Playlist Plus soundscape as a Sounder soundscape (not yet normalized).
 * @param {object} pp  Playlist Plus soundscape
 * @param {object} lookups
 * @param {(playlistId: string, soundId: string) => {name: string, path: string, uuid: string, volume?: number}|null} lookups.sound
 * @param {(text: string) => Set<string>} [lookups.tags]
 * @returns {{scape: object, skipped: number}}
 */
export function convertScape(pp, { sound, tags = () => new Set() }) {
  let skipped = 0;
  const layers = [];
  for (const ref of pp.ambient ?? []) {
    const s = ref.source === 'native' ? sound(ref.playlistId, ref.soundId) : null;
    if (!s?.path) {
      skipped++;
      continue;
    }
    // The same file copied into several playlists is one layer.
    if (layers.some((l) => l.src === s.path)) continue;
    layers.push({ name: s.name, src: s.path, ref: s.uuid, volume: Math.min(1, Math.max(0.1, s.volume ?? 0.5)) });
  }
  const oneShots = [];
  for (const ref of pp.effects ?? []) {
    const s = ref.source === 'native' ? sound(ref.playlistId, ref.soundId) : null;
    if (!s?.path) {
      skipped++;
      continue;
    }
    if (oneShots.some((o) => o.srcs[0] === s.path)) continue;
    oneShots.push({ name: s.name, srcs: [s.path], minDelay: 30, maxDelay: 90 });
  }
  let mood = null;
  const syrLayers = [];
  for (const item of pp.syrinscape ?? []) {
    const id = String(item.id ?? '').replace(/^[me]:/, '');
    if (!/^\d+$/.test(id)) {
      skipped++;
      continue;
    }
    if (item.type === 'mood') {
      mood ??= { sid: `m:${id}`, name: item.name ?? '' };
    } else if (String(item.subType ?? '').toLowerCase() === 'oneshot') {
      oneShots.push({ name: item.name || `Element ${id}`, srcs: [`syrinscape:e:${id}`], minDelay: 30, maxDelay: 90 });
    } else {
      syrLayers.push({ sid: `e:${id}`, name: item.name ?? '' });
    }
  }
  const found = tags([pp.name, ...layers.map((l) => l.name)].join(' '));
  const icon = ICONS.find(([tag]) => found.has(tag))?.[1] ?? 'fa-solid fa-tree';
  return {
    scape: {
      id: pp.id,
      name: pp.name,
      icon,
      music: { playlistId: pp.musicPlaylistId ?? null, trackUuid: null },
      layers,
      oneShots,
      syrinscape: { mood, layers: syrLayers },
    },
    skipped,
  };
}

/**
 * Which soundscape a journal's playlist link stands for. Several soundscapes often share one
 * music playlist (every hex around the Tors of Levenies), so the journal decides: its hex number
 * first, then a name match, then a playlist only one soundscape uses.
 * @param {object[]} candidates soundscapes whose music is the linked playlist
 * @param {{journalName?: string, pageName?: string, label?: string}} where
 * @returns {object|null}
 */
export function matchScape(candidates, { journalName = '', pageName = '', label = '' } = {}) {
  if (!candidates?.length) return null;
  const hex = hexOf(journalName) ?? hexOf(pageName);
  if (hex) {
    const byHex = candidates.filter((s) => hexOf(s.name) === hex);
    if (byHex.length === 1) return byHex[0];
  }
  const names = new Set([journalName, pageName, label].map(simple).filter(Boolean));
  const byName = candidates.filter((s) => names.has(simple(s.name)));
  if (byName.length === 1) return byName[0];
  return candidates.length === 1 ? candidates[0] : null;
}

const MACRO_LINK = /@UUID\[Macro\.([A-Za-z0-9]{16})\](\{([^}]*)\})?/g;
/** "(music, ambience and Syrinscape, via Playlist Plus)" after the link: now it's Sounder. */
const VIA_PLAYLIST_PLUS = /(via|דרך)\s+(Playlist\s*Plus|פלייליסט\s*פלוס)/i;

/**
 * Swap each "play this soundscape in Playlist Plus" macro link for a Sounder link to the same
 * soundscape. The link keeps its label; a "via Playlist Plus" note right after it now says Sounder.
 * Macros that aren't Playlist Plus soundscapes (traps, doors, map browsers) are left alone.
 * @param {string} html page content
 * @param {(macroId: string) => {id: string, name: string}|null} scapeForMacro
 * @returns {{html: string, replaced: number}}
 */
export function replacePlaylistPlusLinks(html, scapeForMacro) {
  let replaced = 0;
  let text = String(html ?? '');
  text = text.replace(MACRO_LINK, (link, macroId, _braces, label) => {
    const scape = scapeForMacro(macroId);
    if (!scape) return link;
    replaced++;
    const shown = (label ?? scape.name).replace(/[{}]/g, '');
    const out = `@Sounder[${scape.id}]{${shown}}`;
    return out;
  });
  if (replaced) {
    // Only the note in the same paragraph as a replaced link.
    text = text.replace(/@Sounder\[[^\]]+\]\{[^}]*\}[^<]{0,160}/g, (segment) => segment.replace(VIA_PLAYLIST_PLUS, (_m, via) => `${via} Sounder`));
  }
  return { html: text, replaced };
}

/* -------------------------------------------- */
/*  Foundry                                     */
/* -------------------------------------------- */

export const BACKUP_FLAG = 'beforePlaylistPlusLinks';

/** Playlist Plus soundscapes still stored in this world (the module need not be active). */
export function readPlaylistPlusScapes() {
  const stored = game.settings.storage.get('world').getSetting('playlist-plus.soundscapes');
  let value = stored?.value ?? stored?._source?.value ?? [];
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      value = [];
    }
  }
  return Array.isArray(value) ? value.filter((s) => s?.id && s?.name) : [];
}

function soundLookup(playlistId, soundId) {
  const s = game.playlists.get(playlistId)?.sounds.get(soundId);
  return s ? { name: s.name, path: s.path, uuid: s.uuid, volume: s.volume } : null;
}

/** Everything the import would do, without doing it. */
export function planImport({ existingIds, tagText }) {
  const pp = readPlaylistPlusScapes();
  const scapes = [];
  let skipped = 0;
  for (const raw of pp) {
    if (existingIds.has(raw.id)) continue;
    const { scape, skipped: missing } = convertScape(raw, { sound: soundLookup, tags: tagText });
    skipped += missing;
    // Playlist Plus "effects" are sometimes whole ambience loops; those become (switched off) layers.
    const tidy = fixMusicLayers(splitLongEffects(normalizeSoundscape(scape), isLongSound).scape, isMusicSound);
    scapes.push(tidy.scape);
  }
  // Journal pages: which "play in Playlist Plus" macro links become Sounder links.
  const ppIds = new Set(pp.map((s) => s.id));
  const names = new Map(pp.map((s) => [s.id, s.name]));
  const macroScape = new Map();
  const scapeForMacro = (macroId) => {
    if (!macroScape.has(macroId)) {
      const command = game.macros.get(macroId)?.command ?? '';
      const found = [...new Set((command.match(/[A-Za-z0-9]{16}/g) ?? []).filter((id) => ppIds.has(id)))];
      macroScape.set(macroId, found.length === 1 ? { id: found[0], name: names.get(found[0]) } : null);
    }
    return macroScape.get(macroId);
  };
  const pages = [];
  let links = 0;
  for (const entry of game.journal) {
    for (const page of entry.pages) {
      const html = page.text?.content;
      if (!html || !html.includes('@UUID[Macro.')) continue;
      const result = replacePlaylistPlusLinks(html, scapeForMacro);
      if (!result.replaced) continue;
      links += result.replaced;
      pages.push({ page, html: result.html });
    }
  }
  return { total: pp.length, scapes, skipped, pages, links };
}

/** Write the journal changes, keeping each page's text from before in a flag for undo. */
export async function applyJournalLinks(pages, moduleId) {
  const updates = pages.map(({ page, html }) => {
    const update = { _id: page.id, 'text.content': html };
    if (page.getFlag(moduleId, BACKUP_FLAG) === undefined) update[`flags.${moduleId}.${BACKUP_FLAG}`] = page.text.content;
    return { entry: page.parent, update };
  });
  const byEntry = new Map();
  for (const { entry, update } of updates) {
    if (!byEntry.has(entry)) byEntry.set(entry, []);
    byEntry.get(entry).push(update);
  }
  for (const [entry, list] of byEntry) await entry.updateEmbeddedDocuments('JournalEntryPage', list);
  return updates.length;
}

/** Put every page Sounder linked back the way it was. */
export async function undoJournalLinks(moduleId) {
  let restored = 0;
  for (const entry of game.journal) {
    const list = entry.pages
      .filter((p) => typeof p.getFlag(moduleId, BACKUP_FLAG) === 'string')
      .map((p) => ({ _id: p.id, 'text.content': p.getFlag(moduleId, BACKUP_FLAG), [`flags.${moduleId}.-=${BACKUP_FLAG}`]: null }));
    if (!list.length) continue;
    await entry.updateEmbeddedDocuments('JournalEntryPage', list);
    restored += list.length;
  }
  return restored;
}
