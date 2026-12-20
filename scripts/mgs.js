import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';
import { tagTrack } from './tagger.js';

/**
 * Michael Ghelfi Studios through its MGS Toolbox module: its streamed effects become library
 * effects (fired for the whole table by MGS Toolbox itself), and the catalogue's keywords and
 * moods tag the MGS tracks the GM downloaded or streams through the MGS soundboard.
 */

const MGS = 'mgs-toolbox';
const PREFIX = 'mgs:sfx:';

let items = null;
/** trackId → tags from the catalogue, and file path → trackId for downloaded tracks. */
let tagsByTrack = new Map();
let trackByPath = new Map();

export const isMgsUuid = (uuid) => typeof uuid === 'string' && uuid.startsWith(PREFIX);

function mgsApi() {
  const mod = game.modules.get(MGS);
  return mod?.active ? (mod.api ?? null) : null;
}

export const mgsAvailable = () => !!mgsApi()?.sfx;

/** Read the MGS catalogue and effects (GM only; needs MGS Toolbox connected to an account). */
export async function loadMgs() {
  items = [];
  tagsByTrack = new Map();
  trackByPath = new Map();
  if (!game.user.isGM || !getSetting(SETTINGS.mgsSounds)) return;
  const api = mgsApi();
  if (!api) return;
  try {
    if (api.soundboard && !api.soundboard.loaded) await api.soundboard.load();
    for (const row of api.soundboard?.rows ?? []) {
      const tags = [...tagTrack({ own: [row.title ?? '', ...(row.keywords ?? []), ...(row.moods ?? [])] })];
      if (tags.length) tagsByTrack.set(String(row.id), tags);
    }
    const library = game.settings.get(MGS, 'library') ?? {};
    for (const [trackId, entry] of Object.entries(library)) if (entry?.path) trackByPath.set(entry.path, String(trackId));
  } catch (err) {
    console.warn(`${MODULE_ID} | MGS catalogue unavailable`, err);
  }
  try {
    const { effects = [] } = (await api.sfx?.index?.()) ?? {};
    items = effects
      .filter((e) => e.entitled)
      .map((e) => {
        const tags = [...tagTrack({ own: [e.label, ...(e.keywords ?? [])] })];
        return {
          uuid: `${PREFIX}${e.key}`,
          id: e.key,
          key: e.key,
          source: 'mgs',
          name: e.label,
          playlistName: 'MGS Effects',
          playlistId: null,
          path: null,
          kind: 'sfx',
          tags,
          variants: e.variants?.length ?? 1,
          volume: 0.8,
          search: `${e.label} mgs michael ghelfi ${(e.keywords ?? []).join(' ')} ${tags.join(' ')} sfx`.toLowerCase(),
        };
      });
  } catch (err) {
    console.warn(`${MODULE_ID} | MGS effects unavailable`, err);
    items = [];
  }
}

export const mgsItems = () => items ?? [];

/** Catalogue tags for a world track that came from MGS (downloaded, or streamed by its soundboard). */
export function mgsTagsFor(sound) {
  if (!tagsByTrack.size) return [];
  const streamed = sound?.flags?.[MGS]?.stream?.track;
  const trackId = streamed ? String(streamed) : trackByPath.get(sound?.path);
  return trackId ? (tagsByTrack.get(trackId) ?? []) : [];
}

/** MGS effects stream to the whole table only: there is no listening first on one computer. */
export function mgsNoPreview() {
  ui.notifications.info('SOUNDER.Mgs.NoPreview', { localize: true });
}

/** Fire an MGS effect for the whole table (MGS Toolbox streams it to every player). */
export async function fireMgs(uuid) {
  const api = mgsApi();
  if (!api?.sfx || !isMgsUuid(uuid)) return;
  try {
    await api.sfx.play(uuid.slice(PREFIX.length));
  } catch (err) {
    console.warn(`${MODULE_ID} | MGS effect failed`, err);
  }
}
