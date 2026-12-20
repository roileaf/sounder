import { MODULE_ID } from './constants.js';
import {
  catalogItems,
  compactCatalog,
  moodElementSids,
  moodParts,
  partAction,
  rememberMoodParts,
  ringState,
  normalizeSyrinscapeLive,
  parseSid,
  parseSyrinscapeState,
  previewSampleUrl,
  reconcileLive,
  scaleMood,
} from './syrinscape-catalog.js';
import { SETTINGS, getSetting, setSetting } from './settings.js';

/**
 * Syrinscape Online, driven straight through Syrinscape's own web API.
 * The GM's browser sends play/stop requests with the GM's auth token; whatever is
 * connected to that Syrinscape session plays the audio (Sounder's in-Foundry player,
 * the Syrinscape app, or a browser tab). No other Foundry module is needed.
 */

const API = 'https://syrinscape.com/online/frontend-api/';
const CATALOG_URL = 'https://syrinscape.com/account/remote-control-links/';
const CACHE_NAME = 'sounder';
const CACHE_KEY = '/sounder/syrinscape-catalog.json';
const CATALOG_MAX_AGE = 7 * 24 * 3600 * 1000;

export const GENRES = Object.freeze({
  all: null,
  fantasy: ['general-fantasy', 'pathfinder', 'dungeons-and-dragons'],
  pathfinder: ['general-fantasy', 'pathfinder'],
  dnd: ['general-fantasy', 'dungeons-and-dragons'],
  scifi: ['sci-fi'],
});

let catalog = null;
let catalogAt = 0;
let items = null;
let loading = null;

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

export const syrinscapeEnabled = () => !!getSetting(SETTINGS.syrinscapeEnabled);

/** The GM's Syrinscape auth token. Kept in this browser only, never shared with players. */
export function syrinscapeToken() {
  return String(getSetting(SETTINGS.syrinscapeToken) ?? '').trim();
}

/** Can this user send commands to Syrinscape? */
export const canControlSyrinscape = () => game.user.isGM && syrinscapeEnabled() && !!syrinscapeToken();

async function request(url, { method = 'GET' } = {}) {
  const token = syrinscapeToken();
  if (!token) throw new Error(`${MODULE_ID} | no Syrinscape auth token`);
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', authorization: `token ${token}` },
  });
  if (!response.ok) throw new Error(`${MODULE_ID} | Syrinscape ${method} ${url.replace(API, '')} failed: ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const command = (path) => request(`${API}${path}`, { method: 'POST' });

/* -------------------------------------------- */
/*  Catalog                                     */
/* -------------------------------------------- */

async function readCache() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(CACHE_KEY);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function writeCache(data) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(CACHE_KEY, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }));
  } catch (err) {
    console.warn(`${MODULE_ID} | could not cache the Syrinscape catalog`, err);
  }
}

/**
 * Load every mood and element the GM's Syrinscape account can play.
 * Syrinscape asks integrations to fetch this rarely, so it is cached for a week.
 */
export function loadCatalog({ force = false } = {}) {
  if (!canControlSyrinscape()) return Promise.resolve(false);
  loading ??= (async () => {
    try {
      const cached = force ? null : await readCache();
      if (cached?.compact && Date.now() - cached.fetchedAt < CATALOG_MAX_AGE) {
        setCatalog(cached.compact, cached.fetchedAt);
        return true;
      }
      const note = ui.notifications.info('SOUNDER.Syrinscape.Loading', { localize: true, progress: true });
      try {
        const compact = compactCatalog(await request(CATALOG_URL));
        const fetchedAt = Date.now();
        setCatalog(compact, fetchedAt);
        await writeCache({ fetchedAt, compact });
        note.update?.({ pct: 1 });
        ui.notifications.info(game.i18n.format('SOUNDER.Syrinscape.Loaded', { count: compact.length }));
      } finally {
        note.remove?.();
      }
      return true;
    } catch (err) {
      console.error(`${MODULE_ID} | Syrinscape catalog failed`, err);
      ui.notifications.error('SOUNDER.Syrinscape.LoadFailed', { localize: true });
      return false;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

function setCatalog(compact, at) {
  catalog = compact;
  catalogAt = at;
  items = null;
  musicSids = null;
  Hooks.callAll(`${MODULE_ID}.libraryChanged`);
}

export const catalogInfo = () => ({ count: catalog?.length ?? 0, fetchedAt: catalogAt, loading: !!loading });

/** Syrinscape moods and elements as library items, limited to the chosen genres. */
export function syrinscapeItems() {
  if (!catalog || !syrinscapeEnabled()) return [];
  items ??= catalogItems(catalog, { subcategories: GENRES[getSetting(SETTINGS.syrinscapeGenres)] ?? null });
  return items;
}

export function resetSyrinscapeItems() {
  items = null;
}

/* -------------------------------------------- */
/*  What Sounder has started                    */
/* -------------------------------------------- */

export const getSyrinscapeLive = () => normalizeSyrinscapeLive(getSetting(SETTINGS.syrinscapeLive));

async function writeLive(patch) {
  const live = normalizeSyrinscapeLive({ ...getSyrinscapeLive(), ...patch });
  await setSetting(SETTINGS.syrinscapeLive, live);
  return live;
}

export function isSyrinscapeLive(sid) {
  const live = getSyrinscapeLive();
  return [live.mood, live.music, ...live.layers].some((e) => e?.sid === sid && !e.paused);
}

function path(sid, verb) {
  const parsed = parseSid(sid);
  if (!parsed) throw new Error(`${MODULE_ID} | bad Syrinscape id ${sid}`);
  return `${parsed.type}s/${parsed.id}/${verb}/`;
}

/** Ids started in the last few seconds; Syrinscape's state may not list them yet. */
const recent = new Map();
const RECENT_MS = 8000;
const recentSids = () => {
  const now = Date.now();
  for (const [sid, at] of recent) if (now - at > RECENT_MS) recent.delete(sid);
  return new Set(recent.keys());
};

const play = (sid) => {
  recent.set(sid, Date.now());
  return command(path(sid, 'play'));
};
const stop = (sid) => command(path(sid, 'stop'));

/** Run a Syrinscape command and tell the GM if it failed, instead of throwing into a click handler. */
async function guarded(fn) {
  if (!canControlSyrinscape()) {
    ui.notifications.warn('SOUNDER.Syrinscape.NoToken', { localize: true });
    return false;
  }
  try {
    await fn();
    return true;
  } catch (err) {
    console.error(err);
    ui.notifications.error('SOUNDER.Syrinscape.CommandFailed', { localize: true });
    return false;
  }
}

/** A mood is a whole Syrinscape scene; only one runs at a time. */
export function toggleMood(item) {
  return guarded(async () => {
    const live = getSyrinscapeLive();
    if (live.mood?.sid === item.sid) {
      await stop(item.sid);
      return writeLive({ mood: null });
    }
    if (live.mood) await stop(live.mood.sid).catch(() => null);
    await play(item.sid);
    moodRestarted(item.sid);
    await writeLive({ mood: { sid: item.sid, name: item.name } });
  });
}

/** Syrinscape music replaces any other Syrinscape music. */
export function playMusicElement(item) {
  return guarded(async () => {
    const live = getSyrinscapeLive();
    if (live.music && live.music.sid !== item.sid) await stop(live.music.sid).catch(() => null);
    if (live.music?.sid !== item.sid) await play(item.sid);
    await writeLive({ music: { sid: item.sid, name: item.name } });
  });
}

export function stopMusicElement() {
  const live = getSyrinscapeLive();
  if (!live.music) return Promise.resolve(true);
  return guarded(async () => {
    await stop(live.music.sid);
    await writeLive({ music: null });
  });
}

export function toggleLayerElement(item) {
  return guarded(async () => {
    const live = getSyrinscapeLive();
    if (live.layers.some((l) => l.sid === item.sid)) {
      await stop(item.sid);
      return writeLive({ layers: live.layers.filter((l) => l.sid !== item.sid) });
    }
    await play(item.sid);
    await writeLive({ layers: [...live.layers, { sid: item.sid, name: item.name }] });
  });
}

/** Stop one thing Sounder started, whatever it is. */
export function stopLive(sid) {
  return guarded(async () => {
    await stop(sid);
    const live = getSyrinscapeLive();
    await writeLive({
      mood: live.mood?.sid === sid ? null : live.mood,
      music: live.music?.sid === sid ? null : live.music,
      layers: live.layers.filter((l) => l.sid !== sid),
    });
  });
}

/**
 * Pause a mood or loop, or play it again. Syrinscape can only stop and play, so a paused
 * entry is stopped but kept in the list; playing it again starts it over.
 */
export function togglePauseLive(sid) {
  return guarded(async () => {
    const live = getSyrinscapeLive();
    const entry = [live.mood, ...live.layers].find((e) => e?.sid === sid);
    if (!entry) return;
    const paused = !entry.paused;
    await (paused ? stop(sid) : play(sid));
    const set = (e) => (e?.sid === sid ? { ...e, paused } : e);
    await writeLive({ mood: set(live.mood), layers: live.layers.map(set) });
    if (!paused && live.mood?.sid === sid) {
      moodRestarted(sid);
      quietMoodMusic(sid);
      // The mood comes back at its own levels; put the mood slider's level back on it.
      const level = moodVolume(sid);
      if (level !== 1) setTimeout(() => setMoodVolume(sid, level), 2500);
    }
  });
}

/** One-shots just fire. */
export function fireElement(item) {
  return guarded(() => play(item.sid));
}

/**
 * Make Syrinscape play exactly this set (a soundscape's or a suggestion's),
 * stopping what Sounder started that is not in it.
 */
export function applySet({ mood = null, music = null, layers = [] } = {}) {
  return guarded(async () => {
    const live = getSyrinscapeLive();
    const want = new Set([mood?.sid, music?.sid, ...layers.map((l) => l.sid)].filter(Boolean));
    const had = [live.mood, live.music, ...live.layers].filter(Boolean);
    await Promise.all(had.filter((e) => !want.has(e.sid)).map((e) => stop(e.sid).catch(() => null)));
    // A paused entry isn't playing: if the new set wants it, it has to start again.
    const hadSet = new Set(had.filter((e) => !e.paused).map((e) => e.sid));
    for (const sid of want) if (!hadSet.has(sid)) await play(sid);
    await writeLive({ mood, music, layers });
  });
}

let musicSids = null;

/** Element ids the catalog lists as music, in every genre. */
export function isMusicElement(sid) {
  musicSids ??= new Set((catalog ?? []).filter(([, kind]) => kind === 'music').map(([id]) => id));
  return musicSids.has(sid);
}

/** What Syrinscape is playing now, and which of it is music (for the API and checks). */
export async function syrinscapePlaying() {
  if (!canControlSyrinscape()) return null;
  const state = parseSyrinscapeState(await request(`${API}state/`));
  return [...state.playing].map((sid) => ({ sid, music: isMusicElement(sid) }));
}

/**
 * A mood is a whole Syrinscape scene and often brings its own music. When the soundscape has music
 * of its own, stop the mood's music elements so the two don't play over each other. Moods start
 * their elements over a few seconds, so look twice.
 * @param {string} moodSid the mood that was started; nothing happens if it is no longer on
 */
export function quietMoodMusic(moodSid) {
  if (!canControlSyrinscape() || !getSetting(SETTINGS.syrinscapeMoodMusic)) return;
  const check = async () => {
    const live = getSyrinscapeLive();
    if (live.mood?.sid !== moodSid) return;
    let state;
    try {
      state = parseSyrinscapeState(await request(`${API}state/`));
    } catch {
      return;
    }
    const own = live.music?.sid;
    const music = [...state.playing].filter((sid) => sid !== own && isMusicElement(sid));
    await Promise.all(music.map((sid) => stop(sid).catch(() => null)));
  };
  for (const delay of [2500, 7000]) setTimeout(check, delay);
}

/** Stop everything playing in the Syrinscape session, including sounds started outside Sounder. */
export async function stopAllSyrinscape() {
  if (!canControlSyrinscape()) return false;
  return guarded(async () => {
    await command('stop-all/');
    await writeLive({ mood: null, music: null, layers: [] });
  });
}

/* -------------------------------------------- */
/*  Volumes                                     */
/* -------------------------------------------- */

const CHANNELS = { global: 'global-volume', music: 'global-music-volume', oneshot: 'global-oneshot-volume' };

/** Last known session volumes and per-element volumes, so sliders open where Syrinscape is. */
export const syrinscapeVolumes = { global: null, music: null, oneshot: null };
const elementVolumes = new Map();

const debouncers = new Map();
function debounced(key, fn) {
  if (!debouncers.has(key)) debouncers.set(key, foundry.utils.debounce((...args) => fn(...args), 200));
  return debouncers.get(key);
}

/** Syrinscape's master, music or one-shot volume for the session (0 to 1.5). */
export function setChannelVolume(channel, volume) {
  if (!canControlSyrinscape() || !CHANNELS[channel]) return;
  const v = Math.max(0, Math.min(1.5, Number(volume) || 0));
  syrinscapeVolumes[channel] = v;
  debounced(channel, (value) => command(`${CHANNELS[channel]}/${value.toFixed(2)}/`).catch((err) => console.error(err)))(v);
}

/** One playing element's volume (0 to 1). Moods have no volume of their own. */
export function setElementVolume(sid, volume) {
  const parsed = parseSid(sid);
  if (!canControlSyrinscape() || parsed?.type !== 'element') return;
  const v = Math.max(0, Math.min(1, Number(volume) || 0));
  elementVolumes.set(sid, v);
  debounced(sid, (value) => command(`elements/${parsed.id}/set-current-volume/${value.toFixed(2)}/`).catch((err) => console.error(err)))(v);
}

export const elementVolume = (sid) => elementVolumes.get(sid) ?? null;

/** The mood slider: each element's own level at full (base), and where the slider is. */
let moodMix = { sid: null, level: 1, base: new Map() };

/** The sounds of the playing mood, as last read from Syrinscape: { mood, parts, at }. */
let moodPartsCache = { mood: null, parts: [], at: 0, seen: [] };
const partNames = new Map();
let partsLoading = null;
const PARTS_MAX_AGE = 20000;

/** The mood's sounds as last read ([] until read). */
export const moodPartsOf = (moodSid) => (moodPartsCache.mood === moodSid ? moodPartsCache.parts : []);

/** Is the list of the mood's sounds missing or old? Then refreshMoodParts. */
export const moodPartsStale = (moodSid) => moodPartsCache.mood !== moodSid || Date.now() - moodPartsCache.at > PARTS_MAX_AGE;

/**
 * Read which sounds the mood is playing, with their names and levels.
 * @returns {Promise<boolean>} whether the list changed (to redraw)
 */
export function refreshMoodParts(moodSid) {
  if (!canControlSyrinscape() || !moodSid) return Promise.resolve(false);
  partsLoading ??= (async () => {
    try {
      const state = parseSyrinscapeState(await request(`${API}state/`));
      return await readMoodParts(moodSid, state.playing);
    } catch (err) {
      console.error(err);
      return false;
    } finally {
      partsLoading = null;
    }
  })();
  return partsLoading;
}

async function readMoodParts(moodSid, playing) {
  const known = new Map((catalog ?? []).map(([sid, kind, name]) => [sid, { kind, name }]));
  const now = moodElementSids(playing, getSyrinscapeLive());
  // Everything the mood has played since it started; a new mood starts a new list.
  // A new mood (or a reload): start from what this browser remembers of it.
  const stored = moodPartsCache.mood === moodSid ? null : (getSetting(SETTINGS.syrinscapeMoodParts)?.[moodSid] ?? { seen: [], stopped: [] });
  if (stored) {
    stoppedParts.clear();
    for (const sid of stored.stopped ?? []) stoppedParts.add(sid);
  }
  const seen = stored ? (stored.seen ?? []) : moodPartsCache.seen;
  const sids = [...new Set([...seen, ...now])];
  // Elements the catalog doesn't name, and levels not seen yet: ask Syrinscape once each.
  await Promise.all(
    sids
      .filter((sid) => (!known.has(sid) && !partNames.has(sid)) || !elementVolumes.has(sid))
      .map(async (sid) => {
        try {
          const el = await request(`${API}elements/${parseSid(sid).id}/`);
          if (el?.name) partNames.set(sid, String(el.name));
          if (!elementVolumes.has(sid)) elementVolumes.set(sid, Number(el?.current_volume ?? el?.initial_volume ?? 1));
        } catch {
          partNames.set(sid, partNames.get(sid) ?? sid);
        }
      }),
  );
  // Started a moment ago counts as playing: Syrinscape's state can lag a few seconds.
  const parts = moodParts(sids, known, partNames, new Set([...now, ...recentSids()].filter((s) => !stoppedParts.has(s))));
  const changed = moodPartsCache.mood !== moodSid || JSON.stringify(parts) !== JSON.stringify(moodPartsCache.parts);
  if (stored || sids.length !== moodPartsCache.seen.length) saveMoodParts(moodSid, sids);
  moodPartsCache = { mood: moodSid, parts, at: Date.now(), seen: sids };
  return changed;
}

/** One of the mood's sounds set by hand: the mood slider scales it from its new level. */
export function setMoodPartVolume(moodSid, sid, volume) {
  const parsed = parseSid(sid);
  if (!canControlSyrinscape() || parsed?.type !== 'element') return;
  const v = Math.max(0, Math.min(1, Number(volume) || 0));
  elementVolumes.set(sid, v);
  if (moodMix.sid === moodSid && moodMix.level > 0) moodMix.base.set(sid, Math.min(1, v / moodMix.level));
  // Decided once the slider settles, so a drag through 0 doesn't stop and restart it.
  debounced(`part:${sid}`, async (value) => {
    try {
      const action = partAction(value, stoppedParts.has(sid));
      if (action === 'stop') {
        await stop(sid);
        stoppedParts.add(sid);
        markPart(sid, false);
        saveMoodParts(moodSid);
      } else if (action === 'play') {
        await play(sid);
        stoppedParts.delete(sid);
        saveMoodParts(moodSid);
        await command(`elements/${parsed.id}/set-current-volume/${value.toFixed(2)}/`);
        markPart(sid, true);
      } else if (action === 'volume') {
        await command(`elements/${parsed.id}/set-current-volume/${value.toFixed(2)}/`);
        markPart(sid, true);
      }
    } catch (err) {
      console.error(err);
    }
  })(v);
}

/**
 * Pause one of the mood's sounds (stop it, keep its level), or play it again at that level.
 * A sound at 0 comes back at its level in the mood, or full.
 */
export function toggleMoodPart(moodSid, sid) {
  const parsed = parseSid(sid);
  if (parsed?.type !== 'element') return Promise.resolve(false);
  return guarded(async () => {
    if (!stoppedParts.has(sid)) {
      await stop(sid);
      stoppedParts.add(sid);
      markPart(sid, false);
    } else {
      let level = elementVolumes.get(sid) ?? 1;
      if (level <= 0) level = moodMix.sid === moodSid ? Math.min(1, (moodMix.base.get(sid) || 1) * moodMix.level) || 1 : 1;
      await play(sid);
      stoppedParts.delete(sid);
      elementVolumes.set(sid, level);
      await command(`elements/${parsed.id}/set-current-volume/${level.toFixed(2)}/`);
      markPart(sid, true);
    }
    saveMoodParts(moodSid);
  });
}

/** Mood sounds stopped by setting them to 0 (a new mood starts with none). */
const stoppedParts = new Set();

/** Remember the mood's sounds in this browser, so a reload still lists the stopped ones. */
function saveMoodParts(moodSid, seen = moodPartsCache.mood === moodSid ? moodPartsCache.seen : []) {
  const store = rememberMoodParts(getSetting(SETTINGS.syrinscapeMoodParts), moodSid, { seen, stopped: [...stoppedParts] });
  setSetting(SETTINGS.syrinscapeMoodParts, store).catch((err) => console.error(err));
}

/** A mood starting (again) plays all its sounds: none is stopped any more. */
function moodRestarted(moodSid) {
  const store = getSetting(SETTINGS.syrinscapeMoodParts) ?? {};
  if (store[moodSid]?.stopped?.length) {
    setSetting(SETTINGS.syrinscapeMoodParts, { ...store, [moodSid]: { ...store[moodSid], stopped: [] } }).catch((err) => console.error(err));
  }
  if (moodPartsCache.mood === moodSid) {
    stoppedParts.clear();
    moodPartsCache = { ...moodPartsCache, at: 0 };
  }
}

/** Show a mood sound as playing or not right away, before the next check. */
function markPart(sid, playing) {
  moodPartsCache = { ...moodPartsCache, parts: moodPartsCache.parts.map((p) => (p.sid === sid ? { ...p, playing } : p)) };
}

/** The mood slider's position (1 until it is moved, and again for each new mood). */
export const moodVolume = (sid) => (moodMix.sid === sid ? moodMix.level : 1);

/**
 * A mood's volume: Syrinscape has none, so every element the mood plays is scaled from its
 * own level. A quiet bird stays quieter than the rain, at any slider position.
 */
export function setMoodVolume(sid, level) {
  if (!canControlSyrinscape()) return;
  if (moodMix.sid !== sid) moodMix = { sid, level: 1, base: new Map() };
  moodMix.level = Math.max(0, Math.min(1, Number(level) || 0));
  debounced('mood', applyMoodVolume)();
}

async function applyMoodVolume() {
  const mix = moodMix;
  let state;
  try {
    state = parseSyrinscapeState(await request(`${API}state/`));
  } catch (err) {
    return console.error(err);
  }
  // The mood's quiet sounds too, so they come in at the mood's level when they start.
  const seen = moodPartsCache.mood === mix.sid ? moodPartsCache.seen : [];
  const sids = [...new Set([...moodElementSids(state.playing, getSyrinscapeLive()), ...seen])];
  // Elements met for the first time play at the mood's own level for them (nothing has scaled
  // them yet): that is their base. Read fresh; a cached level may be from before the mood.
  await Promise.all(
    sids
      .filter((s) => !mix.base.has(s))
      .map(async (s) => {
        try {
          const el = await request(`${API}elements/${parseSid(s).id}/`);
          const now = Number(el?.current_volume ?? el?.initial_volume ?? 1);
          mix.base.set(s, Math.max(0, Math.min(1, now)));
        } catch {
          mix.base.set(s, 1);
        }
      }),
  );
  if (mix !== moodMix) return;
  for (const [s, v] of scaleMood(new Map(sids.map((s) => [s, mix.base.get(s)])), mix.level)) setElementVolume(s, v);
}

/** Fetch the current volume of elements the deck shows but whose level Sounder has not seen yet. */
export async function loadElementVolumes(sids) {
  const missing = sids.filter((sid) => parseSid(sid)?.type === 'element' && !elementVolumes.has(sid));
  if (!missing.length || !canControlSyrinscape()) return false;
  await Promise.all(
    missing.map(async (sid) => {
      try {
        const el = await request(`${API}elements/${parseSid(sid).id}/`);
        elementVolumes.set(sid, Number(el?.current_volume ?? el?.initial_volume ?? 1));
      } catch {
        elementVolumes.set(sid, 1);
      }
    }),
  );
  return true;
}

/* -------------------------------------------- */
/*  Sync with Syrinscape                        */
/* -------------------------------------------- */

/**
 * Ask Syrinscape what is really playing. Updates the session volumes, drops what was stopped
 * outside Sounder, and reports how many other sounds Syrinscape is playing.
 * @returns {Promise<{other:number}|null>}
 */
export async function syncSyrinscape() {
  if (!canControlSyrinscape()) return null;
  let state;
  try {
    state = parseSyrinscapeState(await request(`${API}state/`));
  } catch {
    return null;
  }
  Object.assign(syrinscapeVolumes, Object.fromEntries(Object.entries(state.volumes).filter(([, v]) => v !== null)));
  const live = getSyrinscapeLive();
  const next = reconcileLive(live, state.playing, recentSids());
  if (JSON.stringify(next) !== JSON.stringify(live) && game.user.isActiveGM) await writeLive(next);
  if (next.mood && !next.mood.paused) await readMoodParts(next.mood.sid, state.playing).catch(() => null);
  const mine = new Set([next.mood?.sid, next.music?.sid, ...next.layers.map((l) => l.sid)].filter(Boolean));
  return { other: [...state.playing].filter((sid) => !mine.has(sid)).length };
}

/* -------------------------------------------- */
/*  Preview (this browser only)                 */
/* -------------------------------------------- */

let preview = null;

/** Is this Syrinscape sound being previewed here? */
export const isPreviewingSyrinscape = (sid) => preview?.sid === sid;

export function stopSyrinscapePreview() {
  if (!preview) return;
  preview.audio.pause();
  preview.audio.removeAttribute('src');
  preview = null;
}

/**
 * Hear a Syrinscape sound yourself without sending it to the table: plays one of the element's
 * samples (a mood's first element) in this browser. Nothing reaches the Syrinscape session.
 */
export async function toggleSyrinscapePreview(item, { onEnd } = {}) {
  if (preview?.sid === item.sid) {
    stopSyrinscapePreview();
    return false;
  }
  stopSyrinscapePreview();
  if (!canControlSyrinscape()) {
    ui.notifications.warn('SOUNDER.Syrinscape.NoToken', { localize: true });
    return false;
  }
  try {
    const parsed = parseSid(item.sid);
    let elementUrl = `${API}elements/${parsed.id}/`;
    if (parsed.type === 'mood') {
      const mood = await request(`${API}moods/${parsed.id}/`);
      elementUrl = mood?.elements?.find((e) => e?.element)?.element;
      if (!elementUrl?.startsWith(API)) throw new Error('mood has no elements');
    }
    const element = await request(elementUrl);
    const sampleUrl = previewSampleUrl(element);
    if (!sampleUrl?.startsWith(API)) throw new Error('element has no samples');
    const sample = await request(sampleUrl);
    if (!sample?.audio_url) throw new Error('sample has no audio');
    const audio = new Audio(sample.audio_url);
    audio.volume = Math.min(1, game.settings.get('core', 'globalInterfaceVolume') ?? 0.5);
    audio.loop = item.kind !== 'sfx';
    audio.onended = () => {
      if (preview?.audio === audio) preview = null;
      onEnd?.();
    };
    preview = { sid: item.sid, audio };
    await audio.play();
    return true;
  } catch (err) {
    console.warn(`${MODULE_ID} | Syrinscape preview failed`, err);
    stopSyrinscapePreview();
    ui.notifications.warn('SOUNDER.Syrinscape.PreviewFailed', { localize: true });
    return false;
  }
}

/**
 * The playing mood as a mixer row, with its sounds under it when the setting is on.
 * Starts reading the sounds when the list is missing or old; onChange redraws once they're in.
 */
export function moodRow(mood, onChange) {
  if (!mood) return [];
  const open = !!getSetting(SETTINGS.miniState)?.moodPartsOpen;
  const row = { sid: mood.sid, name: mood.name, mood: true, level: moodVolume(mood.sid), paused: !!mood.paused, parts: [], partsOpen: open };
  if (mood.paused || !getSetting(SETTINGS.moodParts)) return [row];
  if (moodPartsStale(mood.sid)) refreshMoodParts(mood.sid).then((changed) => changed && onChange());
  if (open) watchMood(mood.sid, onChange);
  row.rings = !!getSetting(SETTINGS.sampleRings);
  row.parts = moodPartsOf(mood.sid).map((p) => {
    const level = elementVolume(p.sid) ?? 1;
    // At 0 it's silent (and soon stopped): shown as not playing.
    const stopped = stoppedParts.has(p.sid);
    return { ...p, level, stopped, playing: p.playing && level > 0 && !stopped };
  });
  return [row];
}

/** While a mood's list is open, check every few seconds which of its sounds are playing. */
let watch = null;
const WATCH_MS = 5000;
function watchMood(moodSid, onChange) {
  if (watch?.mood === moodSid) {
    watch.onChange = onChange;
    return;
  }
  if (watch) clearInterval(watch.timer);
  watch = { mood: moodSid, onChange };
  watch.timer = setInterval(() => {
    const live = getSyrinscapeLive();
    const open = !!getSetting(SETTINGS.miniState)?.moodPartsOpen;
    if (live.mood?.sid !== moodSid || live.mood.paused || !open || !getSetting(SETTINGS.moodParts)) {
      clearInterval(watch.timer);
      watch = null;
      return;
    }
    refreshMoodParts(moodSid).then((changed) => changed && watch?.onChange());
  }, WATCH_MS);
}

/** Fold the mood's sound list away, or open it (one choice for the mini and the mixer, kept per browser). */
export async function toggleMoodParts() {
  const state = getSetting(SETTINGS.miniState) ?? {};
  await setSetting(SETTINGS.miniState, { ...state, moodPartsOpen: !state.moodPartsOpen });
}

/* -------------------------------------------- */
/*  Sample rings                                */
/* -------------------------------------------- */

/**
 * Syrinscape's player in this page tells when each sample of an element starts and how long
 * until the next one: a ring on the element's row runs round in that time, as in Syrinscape.
 * Only when Syrinscape plays inside Foundry (the Syrinscape app sends nothing here).
 */
const samples = new Map();

export function noteSample(elementId, timeToStop, timeToNext) {
  if (!getSetting(SETTINGS.sampleRings)) return;
  const next = Number(timeToNext) > 0 ? Number(timeToNext) : Number(timeToStop);
  if (!(next > 0)) return;
  const sid = `e:${elementId}`;
  samples.set(sid, { at: Date.now(), next });
  for (const el of document.querySelectorAll(`[data-sample-ring="${sid}"]`)) startRing(el, sid);
}

export function noteElementStop(elementId) {
  const sid = `e:${elementId}`;
  samples.delete(sid);
  for (const el of document.querySelectorAll(`[data-sample-ring="${sid}"]`)) el.classList.remove('on');
}

function startRing(el, sid) {
  const state = ringState(samples.get(sid), Date.now());
  el.classList.remove('on');
  if (!state) return;
  el.style.setProperty('--ring-ms', `${state.total}ms`);
  el.style.setProperty('--ring-delay', `${-state.elapsed}ms`);
  void el.offsetWidth; // restart the animation
  el.classList.add('on');
}

/** After a redraw: put each ring back where its sample is. */
export function paintRings(root) {
  for (const el of root?.querySelectorAll?.('[data-sample-ring]') ?? []) startRing(el, el.dataset.sampleRing);
}
