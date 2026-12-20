import { tagTrack } from './tagger.js';

/**
 * Turns Syrinscape's remote-control catalog into Sounder library items.
 * Pure: no Foundry, no network. The catalog rows look like
 * { id: "m:123" | "e:456", type: "mood" | "element", sub_type: "music" | "sfx" | "oneshot", name, soundset, subcategory }.
 */

export const SYRINSCAPE_PREFIX = 'syrinscape:';

export const isSyrinscapeUuid = (uuid) => typeof uuid === 'string' && uuid.startsWith(SYRINSCAPE_PREFIX);

/** Syrinscape element sub-types mapped onto Sounder's kinds. Moods are whole scenes. */
export function syrinscapeKind(row) {
  if (row?.type === 'mood' || String(row?.id ?? '').startsWith('m:')) return 'mood';
  switch (row?.sub_type) {
    case 'music':
      return 'music';
    case 'oneshot':
      return 'sfx';
    default:
      return 'ambience';
  }
}

/** Parse "m:123" into { type: 'mood', id: '123' }. */
export function parseSid(sid) {
  const match = /^([me]):(\d+)$/.exec(String(sid ?? ''));
  if (!match) return null;
  return { type: match[1] === 'm' ? 'mood' : 'element', id: match[2] };
}

/** Keep only what Sounder needs from a catalog row: [sid, kind, name, soundset, subcategory]. */
export function compactCatalog(rows) {
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!parseSid(row?.id) || !row.name) continue;
    out.push([row.id, syrinscapeKind(row), String(row.name), String(row.soundset ?? ''), String(row.subcategory ?? '')]);
  }
  return out;
}

/** Library items from a compact catalog, tagged like playlist tracks so the director can rank them. */
export function catalogItems(compact, { subcategories = null } = {}) {
  const allowed = subcategories ? new Set(subcategories) : null;
  const items = [];
  for (const [sid, kind, name, soundset, subcategory] of Array.isArray(compact) ? compact : []) {
    if (allowed && !allowed.has(subcategory)) continue;
    // Soundsets are written to describe their sounds ("Environment: Forest Rain", "Town: Tavern"), so they count fully.
    const tags = [...tagTrack({ own: [name, soundset] })];
    items.push({
      uuid: `${SYRINSCAPE_PREFIX}${sid}`,
      sid,
      id: sid,
      source: 'syrinscape',
      name,
      playlistName: soundset,
      playlistId: null,
      path: null,
      kind,
      tags,
      repeat: kind !== 'sfx',
      volume: 1,
      subcategory,
      search: `${name} ${soundset} syrinscape ${tags.join(' ')} ${kind}`.toLowerCase(),
    });
  }
  return items;
}

/** What Syrinscape is playing for us, as Sounder tracks it (Syrinscape has no "now playing" endpoint). */
export function normalizeSyrinscapeLive(raw) {
  const entry = (e) => (e && parseSid(e.sid) ? { sid: e.sid, name: String(e.name ?? ''), ...(e.paused ? { paused: true } : {}) } : null);
  const layers = Array.isArray(raw?.layers) ? raw.layers.map(entry).filter(Boolean) : [];
  return {
    mood: entry(raw?.mood),
    music: entry(raw?.music),
    layers: layers.filter((l, i) => layers.findIndex((o) => o.sid === l.sid) === i),
  };
}

export const syrinscapeLiveEmpty = (live) => !live.mood && !live.music && !live.layers.length;

const vol = (v, max) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Number(v))) : null);

/**
 * Read Syrinscape's /state/ reply: the session's three master volumes and the ids playing now.
 * Shape: { global: { volume, music_volume, oneshot_volume }, mood: { "<id>": { is_playing } }, element: { ... } }.
 */
export function parseSyrinscapeState(raw) {
  const g = raw?.global ?? {};
  const playing = new Set();
  for (const [kind, prefix] of [['mood', 'm'], ['element', 'e']]) {
    for (const [id, entry] of Object.entries(raw?.[kind] ?? {})) {
      if (entry?.is_playing && /^\d+$/.test(id)) playing.add(`${prefix}:${id}`);
    }
  }
  return {
    volumes: { global: vol(g.volume, 1.5), music: vol(g.music_volume, 1.5), oneshot: vol(g.oneshot_volume, 1.5) },
    playing,
    stopped: g.stopped === true,
  };
}

/**
 * Drop what Sounder thinks is playing but Syrinscape says is not (stopped in the Syrinscape app,
 * or a mood that replaced it). Entries started a moment ago are kept: Syrinscape's state can lag.
 */
export function reconcileLive(live, playing, recentSids = new Set()) {
  // Paused entries aren't playing on purpose; they stay until resumed or removed.
  const keep = (e) => !!e && (e.paused || playing.has(e.sid) || recentSids.has(e.sid));
  return {
    mood: keep(live.mood) ? live.mood : null,
    music: keep(live.music) ? live.music : null,
    layers: live.layers.filter(keep),
  };
}

/** Pick the sample to preview from an element's playlist: a random one, so repeated previews vary. */
export function previewSampleUrl(element, random = Math.random) {
  const list = Array.isArray(element?.playlist) ? element.playlist.filter((p) => p?.sample) : [];
  if (!list.length) return null;
  return list[Math.floor(random() * list.length)].sample;
}

/** The elements a mood is playing: everything playing that isn't Sounder's own music or layers. */
export function moodElementSids(playing, live) {
  const mine = new Set([live?.music?.sid, ...(live?.layers ?? []).map((l) => l.sid)].filter(Boolean));
  return [...playing].filter((sid) => sid.startsWith('e:') && !mine.has(sid));
}

/**
 * Each mood element's volume at a mood level: its own level when the slider was first moved,
 * times the slider. The mood's mix keeps its shape; nothing is flattened to one value.
 * @param {Map<string,number>} base element sid -> its level at mood volume 1
 */
export function scaleMood(base, level) {
  const l = Math.max(0, Math.min(1, Number(level) || 0));
  return new Map([...base].map(([sid, v]) => [sid, Math.max(0, Math.min(1, v * l))]));
}

/**
 * The sounds a mood is made of, for listing under it: every element it has played so far
 * (moods bring sounds in and out over time), without music (Sounder quiets a mood's music).
 * Each says whether it is playing now. Named from the catalog; an element the catalog doesn't
 * list keeps the name Syrinscape gave it, if any.
 * @param {string[]} sids    the mood's elements seen so far
 * @param {Map<string,{kind:string,name:string}>} known  catalog entries by sid
 * @param {Map<string,string>} [names]  names fetched from Syrinscape for unknown elements
 * @param {Set<string>} [playing]  the elements playing now
 */
export function moodParts(sids, known, names = new Map(), playing = new Set()) {
  return sids
    .filter((sid) => known.get(sid)?.kind !== 'music')
    .map((sid) => ({ sid, name: known.get(sid)?.name || names.get(sid) || sid, playing: playing.has(sid) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What a mood sound's slider asks of Syrinscape: at 0 the sound stops (silent and not
 * running), above 0 a stopped one plays again, otherwise only its volume changes.
 * @returns {'stop'|'play'|'volume'|null} null when a stopped sound stays at 0
 */
export function partAction(volume, stopped) {
  if (volume <= 0) return stopped ? null : 'stop';
  return stopped ? 'play' : 'volume';
}

/**
 * Keep a mood's sounds (and the ones stopped at 0) in a small per-browser store, so a reload
 * doesn't lose a sound that is stopped and so no longer reported as playing.
 * The newest moods are kept, `max` of them.
 */
export function rememberMoodParts(store, moodSid, { seen, stopped }, max = 10) {
  const rest = Object.entries(store ?? {}).filter(([sid]) => sid !== moodSid);
  return Object.fromEntries([[moodSid, { seen: [...seen], stopped: [...stopped] }], ...rest].slice(0, max));
}

/**
 * Where a sample's progress ring stands: the time from this sample to the next one (or to its
 * end), and how much of it has passed. Null once it has run out.
 * @param {{at:number, next:number}|undefined} sample  when it started (ms clock) and how long it runs
 */
export function ringState(sample, now) {
  if (!sample || !(sample.next > 0)) return null;
  const elapsed = Math.max(0, now - sample.at);
  return elapsed < sample.next ? { total: sample.next, elapsed } : null;
}
