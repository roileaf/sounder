import { keyAffinity, tempoAffinity } from './audio-features.js';
import { TAG_GROUPS, tagText } from './tagger.js';
import { fierceEnough, intensityNear, tensionFit, tensionMoods } from './tension.js';

/**
 * Pure "what fits right now" logic. Turns the game's situation into weighted tags,
 * then ranks library items against them, boosted by what the GM played here before.
 */

/**
 * @param {object} ctx
 * @param {string} [ctx.sceneName]
 * @param {string[]} [ctx.folderNames]
 * @param {string} [ctx.backgroundSrc]
 * @param {string} [ctx.playlistName]   the scene's own linked playlist, if any
 * @param {string} [ctx.playlistId]
 * @param {number} [ctx.darkness]       0..1
 * @param {string} [ctx.weather]
 * @param {boolean} [ctx.inCombat]
 * @param {string[]} [ctx.extraTags]   tags the GM pinned by hand
 * @param {string|null} [ctx.genre]   the game's genre ('fantasy' | 'modern' | 'scifi'); null lets every genre in
 */
export function contextTags(ctx = {}) {
  const tags = new Map();
  const add = (tag, weight) => tags.set(tag, Math.max(tags.get(tag) ?? 0, weight));

  for (const tag of tagText(ctx.sceneName)) add(tag, 2);
  for (const tag of tagText(...(ctx.folderNames ?? []))) add(tag, 1.5);
  for (const tag of tagText(ctx.playlistName)) add(tag, 1.5);
  const file = String(ctx.backgroundSrc ?? '').split('/').slice(-2).join(' ');
  for (const tag of tagText(file)) add(tag, 1);
  for (const tag of tagText(ctx.weather)) add(tag, 1.5);

  const darkness = Number(ctx.darkness) || 0;
  if (darkness >= 0.6) add('night', 1.5);
  else if (darkness <= 0.2 && !tags.has('cave') && !tags.has('dungeon') && !tags.has('interior')) add('day', 0.5);

  if (ctx.inCombat) add('combat', 4);
  for (const tag of ctx.extraTags ?? []) add(tag, 3);

  return {
    tags,
    combat: !!ctx.inCombat,
    playlistId: ctx.playlistId ?? null,
    genre: ctx.genre ?? null,
  };
}

/** Score one library item. Items are {uuid, kind, tags[], playlistId}. */
/** How much a matching key counts: enough to break ties between fitting tracks, never to pick an unfitting one. */
const KEY_WEIGHT = 1.5;

/** The same for a similar tempo. */
const TEMPO_WEIGHT = 1;

/**
 * How much earlier plays count (times log2 of 1 + plays). In a fight it only breaks ties:
 * otherwise a favourite wins at every stage, and the boss sounds like the first round.
 */
const LEARNED_WEIGHT = 2;
const LEARNED_WEIGHT_FIGHT = 0.4;

/** Scenes that want quiet music: a loud, busy track there is wrong even when its tags fit. */
const QUIET_TAGS = ['calm', 'sad', 'mystery', 'night'];

/**
 * How well a track's measured intensity (0 quiet and sparse, 1 loud and driving) suits the moment:
 * a fight wants it high, a quiet night low, and everyday scenes anything but the most intense.
 */
export function intensityFit(intensity, context) {
  if (!Number.isFinite(intensity)) return 0;
  // The GM's dial can ask for a lighter or a harder fight.
  if (context.combat) return Number.isFinite(context.fightIntensity) ? intensityNear(intensity, context.fightIntensity) : intensity;
  const quiet = QUIET_TAGS.some((t) => (context.tags.get(t) ?? 0) >= 1);
  const penalty = quiet ? 3 * Math.max(0, intensity - 0.45) : 1.5 * Math.max(0, intensity - 0.65);
  return penalty ? -penalty : 0;
}

/**
 * Did the plays a scene remembers happen in this kind of moment? Fight music played during
 * this scene's fights says nothing about what fits it when nobody is fighting, and calm music
 * says nothing about its fights.
 */
const historyCounts = (item, context) =>
  item.kind !== 'music' || (item.tags.includes('combat') || item.tags.includes('boss')) === !!context.combat;

/** The GM's tension dial, where it counts: music, outside fights. */
const dialFor = (item, context) => (item.kind === 'music' && !context.combat ? (context.tension ?? 0) : 0);

/** A turned dial replaces the mood of the scene (a "Dark Forest" can be calm); the place stays. */
const MOODS = new Set(TAG_GROUPS.mood);
const PLACES = new Set(TAG_GROUPS.place);
const sceneSays = (tag, dial) => !dial || !MOODS.has(tag);

/** Does a track name places, none of them this scene's? */
const ELSEWHERE = 2.5;
const elsewhere = (item, context) => {
  const places = item.tags.filter((t) => PLACES.has(t));
  return places.length > 0 && !places.some((t) => context.tags.has(t)) && [...context.tags.keys()].some((t) => PLACES.has(t));
};

export function scoreItem(item, context, playCount = 0) {
  let score = 0;
  const dial = dialFor(item, context);
  for (const tag of item.tags) if (sceneSays(tag, dial)) score += context.tags.get(tag) ?? 0;
  const combatTrack = item.tags.includes('combat') || item.tags.includes('boss');
  if (item.kind === 'music') {
    if (context.combat && !combatTrack) score -= 2;
    if (!context.combat && combatTrack && !fierceEnough(item, dial)) score -= 3;
    // The dial's moods weigh more than the place, so music of another place has to be held back.
    if (dial && elsewhere(item, context)) score -= ELSEWHERE;
    // A track in the same or a neighbouring key follows the current one smoothly.
    score += KEY_WEIGHT * keyAffinity(context.key, item.key);
    score += TEMPO_WEIGHT * tempoAffinity(context.tempo, item.tempo);
    // How it was heard to sound: quiet scenes get quiet music, fights get driving music.
    // The GM's tension dial says so itself.
    score += dial ? tensionFit(item, dial) : intensityFit(item.intensity, context);
  }
  if (context.playlistId && item.playlistId === context.playlistId) score += 2;
  if (playCount > 0 && historyCounts(item, context)) {
    // A favourite must not win at every stage of a fight, nor at every setting of the dial.
    const learned = (item.kind === 'music' && context.combat) || dial ? LEARNED_WEIGHT_FIGHT : LEARNED_WEIGHT;
    score += learned * Math.log2(1 + playCount);
  }
  return Math.round(score * 100) / 100;
}

/**
 * Does a track belong in this game? Music or ambience whose name says another genre (a starship in
 * a fantasy game) stays out; one that says nothing fits any game. Sound effects always fit: a
 * "Modern Magic" spell or a robotic construct's attack works in any setting.
 */
export const genreFits = (item, context) =>
  !context?.genre || !item?.genre || [item.genre].flat().includes(context.genre) || (item.kind !== 'music' && item.kind !== 'ambience' && item.kind !== 'mood');

/**
 * Rank items of one kind (or all) for the context.
 * @returns {Array<{item:object, score:number}>}
 */
export function rank(items, context, { kind = null, history = {}, limit = 20, minScore = 0.5 } = {}) {
  const ranked = items
    .filter((item) => (!kind || item.kind === kind) && genreFits(item, context))
    .map((item) => ({ item, score: scoreItem(item, context, history[item.uuid] ?? 0) }))
    .filter((r) => r.score >= minScore)
    .sort(compareRanked);
  // The same file often sits in several playlists; keep only its best-scoring copy.
  const seen = new Set();
  const out = [];
  for (const r of ranked) {
    const key = r.item.path || r.item.uuid;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Best-first picks that don't all come from one playlist: each source gets `perSource` places
 * before any source gets more. Keeps the ranked order.
 * @param {{item: object, score: number}[]} ranked best first
 */
export function spreadPicks(ranked, { limit = 8, perSource = 2 } = {}) {
  const taken = new Set();
  const counts = new Map();
  for (let i = 0; i < ranked.length && taken.size < limit; i++) {
    const source = ranked[i].item.playlistName ?? ranked[i].item.soundset ?? '';
    if ((counts.get(source) ?? 0) >= perSource) continue;
    counts.set(source, (counts.get(source) ?? 0) + 1);
    taken.add(i);
  }
  for (let i = 0; i < ranked.length && taken.size < limit; i++) taken.add(i);
  return [...taken].sort((a, b) => a - b).map((i) => ranked[i]);
}

/**
 * The pick to play next: the best one not heard lately, or once all were, the one heard longest ago.
 * @param {string[]} recent uuids, newest first
 */
export function nextPick(picks, recent = []) {
  const fresh = picks.find((p) => !recent.includes(p.item.uuid));
  if (fresh || !picks.length) return fresh ?? null;
  const age = (p) => recent.indexOf(p.item.uuid);
  return picks.reduce((oldest, p) => (age(p) > age(oldest) ? p : oldest));
}

/**
 * The picks that fit about as well as the best one, for going round among them. With the tension
 * dial turned, one that merely suits the place must not come up just because it wasn't heard lately.
 */
const CLOSE = 2.5;
export const closePicks = (ranked) => ranked.filter((r) => r.score >= ranked[0].score - CLOSE);

/**
 * The track to follow one the director picked: the best fit that isn't the one ending (or the
 * same file in another playlist), nor Syrinscape (Sounder can't tell when that ends), preferring
 * ones not heard lately.
 * @param {{item:object}[]} ranked best first
 * @param {{uuid:string, path?:string}} current
 */
export function continuePick(ranked, current, recent = []) {
  const options = ranked.filter(
    (p) => p.item.uuid !== current?.uuid && !(current?.path && p.item.path === current.path) && p.item.source !== 'syrinscape',
  );
  return nextPick(options, recent);
}

/** Words in a sound's name that mean people's voices rather than a place's background. */
const VOICE = /\b(chant|chants|chanting|voice|voices|whisper|whispers|whispering|singing|prayers?|dialogue|speech|incantation)\b/i;

/**
 * A voice is a foreground sound, not a background layer. One named in quotes is a single
 * character's line ('"Lorghoth the decayer" chant'): never a suggested layer. Other voices (monks
 * chanting) only belong where the scene is a temple.
 */
export function voiceOutOfPlace(item, context) {
  const name = String(item?.name ?? '').trim();
  if (/^["“'‘]/.test(name)) return true;
  return VOICE.test(name) && !context.tags.has('temple');
}

/** Ranked picks with each name kept once (the best copy), leaving out the name of `except`. */
export function uniqueNames(ranked, except = null) {
  const seen = new Set(except ? [sortName(except.item.name)] : []);
  return ranked.filter((r) => {
    const name = sortName(r.item.name);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/**
 * One music track plus up to `maxAmbience` ambience layers that complement each other:
 * a second layer only joins if it brings a tag the first lacks (rain on top of forest).
 * Sounds already in use are told by uuid or file path (the same file can sit in several playlists).
 * @param {object} [options]
 * @param {string[]} [options.skipMusic] playing now: never offered
 * @param {string[]} [options.recentMusic] played lately, newest first: offered only after the rest
 * @param {string[]} [options.playingAmbience] playing now. If any of it fits, the mix keeps it and
 *   offers only music (`keepAmbience`); stepping on (variant) offers other ambience.
 */
export function suggestMix(items, context, { history = {}, maxAmbience = 2, variant = 0, skipMusic = [], recentMusic = [], playingAmbience = [] } = {}) {
  // A weak hint like "it's daytime" alone isn't enough to suggest anything.
  const isIn = (keys, item) => keys.has(item.uuid) || (!!item.path && keys.has(item.path));
  const skip = new Set(skipMusic);
  const lately = (item) => Math.max(recentMusic.indexOf(item.uuid), item.path ? recentMusic.indexOf(item.path) : -1);
  const music = rank(items, context, { kind: 'music', history, limit: 8 + skip.size + recentMusic.length, minScore: 1 })
    .filter((r) => !isIn(skip, r.item))
    .map((r) => ({ r, at: lately(r.item) }))
    // Not played lately first, best first; then the ones played longest ago.
    .sort((a, b) => (a.at < 0 ? 0 : 1) - (b.at < 0 ? 0 : 1) || b.at - a.at)
    .map(({ r }) => r)
    .slice(0, 8);
  // Ambience has to fit the place or weather: "it's night" alone would offer a city ship deck
  // for an underground tunnel.
  const telling = [...context.tags.keys()].filter((t) => t !== 'night' && t !== 'day' && t !== 'combat');
  // An ambience file with music in it would fight the music slot.
  const fitting = rank(items, context, { kind: 'ambience', history, limit: 30, minScore: 1 }).filter(
    (r) => !r.item.hasMusic && r.item.tags.some((t) => telling.includes(t)) && !voiceOutOfPlace(r.item, context),
  );
  // Another suggestion (variant 1, 2, …) starts from the next music track and the next first
  // ambience layer, so the GM can step through several good mixes.
  const n = Math.max(0, Math.floor(Number(variant) || 0));
  const live = new Set(playingAmbience);
  const ambience = fitting.filter((r) => !isIn(live, r.item));
  const fits = ambience.length < fitting.length;
  const firsts = Math.min(ambience.length, 5);
  // With fitting ambience playing, the first step keeps it.
  const steps = firsts + (fits ? 1 : 0);
  const step = steps ? n % steps : 0;
  const keepAmbience = fits && step === 0;
  const start = fits ? Math.max(0, step - 1) : step;
  const order = [...ambience.slice(start), ...ambience.slice(0, start)];
  const chosen = [];
  const covered = new Set();
  for (const candidate of order) {
    if (keepAmbience || chosen.length >= maxAmbience) break;
    if (!chosen.length) {
      chosen.push(candidate);
      candidate.item.tags.forEach((t) => covered.add(t));
      continue;
    }
    const adds = candidate.item.tags.some((t) => context.tags.has(t) && !covered.has(t));
    if (adds && candidate.score >= chosen[0].score * 0.4) {
      chosen.push(candidate);
      candidate.item.tags.forEach((t) => covered.add(t));
    }
  }
  const mi = music.length ? n % music.length : 0;
  return {
    music: music[mi] ?? null,
    // The same track often sits in a pack twice (two files, one name): offer each name once.
    musicAlternatives: uniqueNames(music.filter((_, i) => i !== mi), music[mi]),
    ambience: chosen,
    keepAmbience,
    // How many different mixes there are to step through.
    variants: Math.max(1, music.length, steps),
  };
}

const SKIES = ['rain', 'snow', 'wind'];

/**
 * The biome of the moment, for a soundscape the director builds once and reuses: the scene's
 * strongest place, whether it's night, and the weather. Null when the scene names no place.
 * @returns {{key: string, tags: string[]}|null}
 */
export function biomeOf(context) {
  let place = null;
  let best = 0;
  for (const [tag, weight] of context.tags) {
    if (PLACES.has(tag) && weight > best && tag !== 'snow') [place, best] = [tag, weight];
  }
  if (!place) return null;
  const tags = [place];
  if ((context.tags.get('night') ?? 0) >= 1) tags.push('night');
  for (const sky of SKIES) if ((context.tags.get(sky) ?? 0) >= 1 && !tags.includes(sky)) tags.push(sky);
  return { key: tags.join('-'), tags };
}

/** Most common tags across items, for filter chips. */
export function topTags(items, limit = 14) {
  const counts = new Map();
  for (const item of items) for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }));
}

/** Free-text + tag + kind filter for the library list. */
/**
 * Where a sound comes from: the world's playlists, a module (its compendiums or its folder), a
 * sound folder, or a service (Syrinscape, MGS, dScryb).
 */
export function itemSource(item) {
  switch (item?.source) {
    case 'syrinscape':
    case 'mgs':
    case 'dscryb':
      return item.source;
    case 'compendium':
    case 'folder':
      return item.origin ? `from:${item.origin}` : item.source;
    default:
      return 'playlist';
  }
}

/** Every source a sound counts under: where it's listed, and the module its file comes from. */
export function itemSources(item) {
  const own = itemSource(item);
  const module = item?.module ? `from:${item.module}` : null;
  return module && module !== own ? [own, module] : [own];
}

const SOURCE_ORDER = ['playlist', 'syrinscape', 'mgs', 'dscryb'];

/** The sources the items come from, with how many each: own playlists and services first, then A–Z. */
export function sourceOptions(items) {
  const counts = new Map();
  for (const item of items) {
    for (const id of itemSources(item)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const rank = (id) => (SOURCE_ORDER.includes(id) ? SOURCE_ORDER.indexOf(id) : SOURCE_ORDER.length);
  return [...counts]
    .map(([id, count]) => ({ id, count, label: id.startsWith('from:') ? id.slice(5) : null }))
    .sort((a, b) => rank(a.id) - rank(b.id) || collator.compare(a.label ?? a.id, b.label ?? b.id));
}

export function filterItems(items, { query = '', kind = null, kinds = null, tags = [], source = null } = {}) {
  // One source, or several: a sound from any of them.
  const wanted = (Array.isArray(source) ? source : [source]).filter(Boolean);
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (kind && item.kind !== kind) return false;
    if (kinds && !kinds.includes(item.kind)) return false;
    if (wanted.length && !itemSources(item).some((s) => wanted.includes(s))) return false;
    if (tags.length && !tags.every((t) => item.tags.includes(t))) return false;
    if (!words.length) return true;
    const hay = item.search;
    return words.every((w) => hay.includes(w));
  });
}

/** Record that something was played in a scene, keeping the table small. */
export function recordPlay(history, sceneKey, uuid, maxPerScene = 40) {
  const next = { ...history };
  const scene = { ...(next[sceneKey] ?? {}) };
  scene[uuid] = (scene[uuid] ?? 0) + 1;
  const entries = Object.entries(scene).sort((a, b) => b[1] - a[1]).slice(0, maxPerScene);
  next[sceneKey] = Object.fromEntries(entries);
  return next;
}

/** Name used for sorting: ignores leading quotes and punctuation ("'A healer'" sorts as "a healer"). */
export const sortName = (name) => String(name ?? '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase();

/**
 * Order for scored lists: best fit first; on a tie your own playlists before Syrinscape
 * (they are what you set up for this campaign), then by name.
 */
export function compareRanked(a, b) {
  const score = (b.score ?? 0) - (a.score ?? 0);
  if (score) return score;
  const own = (itemSource(a.item) === 'syrinscape') - (itemSource(b.item) === 'syrinscape');
  if (own) return own;
  return collator.compare(nameKey(a.item), nameKey(b.item));
}

// Sorting ~30k sounds makes ~450k comparisons: work out each name's sort key once, and compare
// with one shared collator (much faster than String#localeCompare).
const collator = new Intl.Collator(undefined, { sensitivity: 'base' });
const nameKeys = new WeakMap();
function nameKey(item) {
  let key = nameKeys.get(item);
  if (key === undefined) {
    key = sortName(item.name);
    nameKeys.set(item, key);
  }
  return key;
}

/**
 * Why an item fits the context, for showing the reasoning to the GM.
 * @returns {{tags:string[], learned:boolean, scenePlaylist:boolean, strong:boolean}}
 */
export function explainMatch(item, context, playCount = 0) {
  const dial = dialFor(item, context);
  const fits = item.tags
    .filter((t) => context.tags.has(t) && sceneSays(t, dial))
    .sort((a, b) => context.tags.get(b) - context.tags.get(a));
  // With the tension dial turned, the moods it asked for come first.
  const moods = tensionMoods(item, dial);
  const tags = [...new Set([...moods, ...fits])];
  const weight = moods.length + fits.reduce((sum, t) => sum + context.tags.get(t), 0);
  const scenePlaylist = !!context.playlistId && item.playlistId === context.playlistId;
  const sameKey = item.kind === 'music' && keyAffinity(context.key, item.key) > 0;
  const sameTempo = item.kind === 'music' && tempoAffinity(context.tempo, item.tempo) >= 0.5;
  return { tags, learned: playCount > 0 && historyCounts(item, context), scenePlaylist, sameKey, sameTempo, strong: weight >= 1 || scenePlaylist };
}

/** Does the context carry any real signal (more than a faint "it's daytime")? */
export const hasStrongContext = (context) => [...context.tags.values()].some((w) => w >= 1);
