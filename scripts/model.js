import { normalizeSyrinscapeLive } from './syrinscape-catalog.js';
import { LIMITS } from './constants.js';

/**
 * Soundscape data model. Plain objects, stored in a world setting.
 *
 * Soundscape {
 *   id, name, icon,
 *   fade: seconds used when the soundscape starts or stops,
 *   music: { playlistId: string|null },
 *   layers:   [{ id, name, src, volume, enabled }]                       looped ambience
 *   oneShots: [{ id, name, srcs[], volume, minDelay, maxDelay, enabled, pan }]  random spot effects
 * }
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function str(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback;
}

export function makeId(random = Math.random) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let id = '';
  for (let i = 0; i < 16; i++) id += chars[Math.floor(random() * chars.length)];
  return id;
}

/** Turn "a.ogg\n  b.ogg\n\n" (or an array) into a clean list of paths. */
export function parseSrcList(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/);
  return [...new Set(list.map((s) => str(s)).filter(Boolean))];
}

/** Derive a readable name from a file path: "sounds/forest_birds-01.ogg" -> "forest birds 01". */
export function nameFromSrc(src) {
  const file = String(src ?? '').split('/').pop() ?? '';
  const base = decodeURIComponent(file.replace(/\.[^.]+$/, ''));
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Sound';
}

export function normalizeLayer(raw = {}, random = Math.random) {
  const src = str(raw.src);
  return {
    id: str(raw.id) || makeId(random),
    name: str(raw.name) || (src ? nameFromSrc(src) : 'Layer'),
    src,
    volume: clamp(num(raw.volume, 0.5), 0, 1),
    enabled: raw.enabled !== false,
    // The library track this layer came from, when it came from one.
    ref: str(raw.ref) || null,
  };
}

export function normalizeOneShot(raw = {}, random = Math.random) {
  const srcs = parseSrcList(raw.srcs);
  let minDelay = clamp(num(raw.minDelay, 20), LIMITS.minOneShotDelay, LIMITS.maxOneShotDelay);
  let maxDelay = clamp(num(raw.maxDelay, 60), LIMITS.minOneShotDelay, LIMITS.maxOneShotDelay);
  if (maxDelay < minDelay) [minDelay, maxDelay] = [maxDelay, minDelay];
  return {
    id: str(raw.id) || makeId(random),
    name: str(raw.name) || (srcs[0] ? nameFromSrc(srcs[0]) : 'Spot effect'),
    srcs,
    volume: clamp(num(raw.volume, 0.6), 0, 1),
    minDelay,
    maxDelay,
    pan: clamp(num(raw.pan, 0.7), 0, 1),
    enabled: raw.enabled !== false,
    // Set on effects the director added for a creature on the scene ("wolf"), so it can swap them later.
    creature: str(raw.creature) || null,
  };
}

export function normalizeSoundscape(raw = {}, random = Math.random) {
  return {
    id: str(raw.id) || makeId(random),
    name: str(raw.name) || 'New Soundscape',
    icon: str(raw.icon) || 'fa-solid fa-tree',
    fade: clamp(num(raw.fade, 3), 0, LIMITS.maxFadeSeconds),
    music: {
      playlistId: str(raw.music?.playlistId) || null,
      // A single track instead of a whole playlist (picked by the director or saved from a live mix).
      trackUuid: str(raw.music?.trackUuid) || null,
    },
    tags: parseSrcList(raw.tags),
    // Set on soundscapes the director built for a biome ("forest-night"), which it reuses there.
    biome: str(raw.biome) || null,
    layers: (Array.isArray(raw.layers) ? raw.layers : []).map((l) => normalizeLayer(l, random)),
    oneShots: (Array.isArray(raw.oneShots) ? raw.oneShots : []).map((o) => normalizeOneShot(o, random)),
    // Syrinscape mood and looping elements started with the soundscape (its music lives in music.trackUuid).
    syrinscape: (({ mood, layers }) => ({ mood, layers }))(normalizeSyrinscapeLive(raw.syrinscape)),
  };
}

export function normalizeSoundscapes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const scape = normalizeSoundscape(raw);
    if (seen.has(scape.id)) continue;
    seen.add(scape.id);
    out.push(scape);
  }
  return out;
}

/** Shape of the world-level "what is playing" state every client reconciles against. */
export function normalizeActiveState(raw = {}) {
  const mix = {};
  for (const [key, value] of Object.entries(raw?.mix ?? {})) {
    const n = Number(value);
    if (Number.isFinite(n)) mix[key] = clamp(n, 0, 1);
  }
  return {
    id: str(raw?.id) || null,
    master: clamp(num(raw?.master, 1), 0, 1),
    mix,
    // Layers added on the fly from the library or a suggestion, on top of the soundscape (if any).
    extra: (Array.isArray(raw?.extra) ? raw.extra : []).map((l) => normalizeLayer(l)).filter((l) => l.src),
    // The soundscape's own layers switched off for now; the saved soundscape keeps them.
    off: [...new Set((Array.isArray(raw?.off) ? raw.off : []).map(str).filter(Boolean))],
    // Layers paused for now: silent, but still listed so one click brings them back.
    paused: [...new Set((Array.isArray(raw?.paused) ? raw.paused : []).map(str).filter(Boolean))],
    combat: raw?.combat
      ? {
          previousId: str(raw.combat.previousId) || null,
          previousTracks: parseSrcList(raw.combat.previousTracks),
          previousDirected: str(raw.combat.previousDirected) || null,
          previousExtra: (Array.isArray(raw.combat.previousExtra) ? raw.combat.previousExtra : [])
            .map((l) => normalizeLayer(l))
            .filter((l) => l.src),
        }
      : null,
  };
}

/**
 * Convert expanded form data (objects keyed "0","1",…) back into ordered arrays.
 * FormDataExtended + expandObject gives `{layers: {0: {...}, 1: {...}}}`.
 */
export function indexedToArray(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value)
    .filter((k) => /^\d+$/.test(k))
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => value[k]);
}

/**
 * Spot effects are short one-shots. An "effect" that is really a loop (an ambience bed or a music
 * track, as Playlist Plus imports often have) moves to the soundscape's layers, switched off, so
 * nothing is lost and the GM can turn it on in the editor.
 * @param {object} scape normalized soundscape
 * @param {(src: string) => boolean} isLong
 * @returns {{scape: object, moved: number}}
 */
export function splitLongEffects(scape, isLong) {
  let moved = 0;
  const oneShots = [];
  const layers = [...scape.layers];
  for (const shot of scape.oneShots) {
    const long = shot.srcs.filter((src) => isLong(src));
    if (!long.length) {
      oneShots.push(shot);
      continue;
    }
    moved += long.length;
    for (const src of long) {
      if (layers.some((l) => l.src === src)) continue;
      layers.push(normalizeLayer({ name: shot.name, src, volume: 0.5, enabled: false }));
    }
    const short = shot.srcs.filter((src) => !isLong(src));
    if (short.length) oneShots.push({ ...shot, srcs: short });
  }
  return { scape: moved ? { ...scape, layers, oneShots } : scape, moved };
}

/**
 * Ambience layers are ambience. A music track among them (Playlist Plus imports often have one)
 * plays over the soundscape's own music, so it is switched off; if the soundscape has no music
 * yet, the track becomes its music.
 * @param {object} scape normalized soundscape
 * @param {(src: string) => boolean} isMusic
 * @returns {{scape: object, changed: number}}
 */
export function fixMusicLayers(scape, isMusic) {
  let changed = 0;
  let music = scape.music;
  const layers = scape.layers.map((layer) => {
    if (!layer.enabled || !isMusic(layer.src)) return layer;
    changed++;
    if (!music.playlistId && !music.trackUuid && layer.ref) music = { ...music, trackUuid: layer.ref };
    return { ...layer, enabled: false };
  });
  return { scape: changed ? { ...scape, music, layers } : scape, changed };
}

/**
 * Syrinscape music belongs in the music slot, not among the Syrinscape ambience layers. It becomes
 * the soundscape's music when there is none; otherwise the soundscape's own music wins.
 * @param {object} scape normalized soundscape
 * @param {(sid: string) => boolean} isMusic
 * @returns {{scape: object, changed: number}}
 */
export function fixSyrinscapeMusic(scape, isMusic) {
  const music = scape.syrinscape.layers.filter((l) => isMusic(l.sid));
  if (!music.length) return { scape, changed: 0 };
  const hasMusic = !!(scape.music.playlistId || scape.music.trackUuid);
  return {
    scape: {
      ...scape,
      music: hasMusic ? scape.music : { ...scape.music, trackUuid: `syrinscape:${music[0].sid}` },
      syrinscape: { ...scape.syrinscape, layers: scape.syrinscape.layers.filter((l) => !isMusic(l.sid)) },
    },
    changed: music.length,
  };
}
