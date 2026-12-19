import { TAG_GROUPS, tagText, tokenize } from './tagger.js';

/**
 * Picks spot effects (short one-shots) that fit a soundscape: birds and frogs for a swamp,
 * drips and rumbles for a cave. Pure: callers pass the library and a uuid lookup.
 */

const SETTING_TAGS = new Set([...TAG_GROUPS.place, ...TAG_GROUPS.weather]);
const FIGHT_TAGS = ['combat', 'boss'];
const VARIANT_WORDS = new Set(['var', 'variation', 'variant', 'take', 'alt', 'version', 'sfx', 'fx', 'loop', 'oneshot', 'one', 'shot']);

/** "Bird Call 03b" and "bird_call-07" are variants of one effect: "bird call". */
export function variantBase(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, '')
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !VARIANT_WORDS.has(w))
    .join(' ')
    .trim();
}

/**
 * Ambient cues: the kinds of short sounds that make a place feel alive, and where each belongs.
 * A spot effect must name one of these. That keeps out story events ("Destroy Bronze Frog Statue"),
 * spells and monsters that only share a soundset with a place.
 */
export const CUES = Object.freeze({
  birds: {
    words: ['bird', 'birds', 'birdsong', 'chirp', 'chirping', 'tweet', 'songbird', 'crow', 'crows', 'raven', 'caw', 'hawk', 'eagle', 'woodpecker', 'cuckoo', 'heron', 'loon', 'pigeon', 'dove', 'sparrow'],
    fits: ['forest', 'plains', 'hills', 'swamp', 'village', 'day', 'mountain', 'ruins'],
  },
  owls: { words: ['owl', 'owls', 'hoot', 'nightjar'], fits: ['forest', 'night', 'swamp', 'ruins'] },
  seabirds: { words: ['gull', 'gulls', 'seagull', 'seagulls', 'albatross'], fits: ['water'] },
  frogs: { words: ['frog', 'frogs', 'toad', 'toads', 'croak', 'croaking', 'bullfrog'], fits: ['swamp', 'water', 'night'] },
  insects: {
    words: ['cricket', 'crickets', 'cicada', 'cicadas', 'mosquito', 'mosquitos', 'mosquitoes', 'fly', 'flies', 'buzz', 'buzzing', 'bee', 'bees', 'insect', 'insects', 'locust'],
    fits: ['swamp', 'forest', 'plains', 'night', 'desert'],
  },
  wolves: { words: ['wolf', 'wolves', 'howl', 'howling', 'coyote', 'jackal'], fits: ['forest', 'hills', 'mountain', 'snow', 'night', 'plains'] },
  drips: { words: ['drip', 'drips', 'dripping', 'droplet', 'droplets', 'drop', 'drops', 'trickle', 'leak'], fits: ['cave', 'dungeon', 'ruins'] },
  rocks: { words: ['rockfall', 'pebble', 'pebbles', 'rubble', 'rumble', 'rumbling', 'debris', 'crumble', 'landslide'], fits: ['cave', 'mountain', 'dungeon', 'ruins'] },
  vermin: { words: ['bat', 'bats', 'rat', 'rats', 'squeak', 'squeaks', 'scurry', 'scurrying', 'skitter', 'skittering'], fits: ['cave', 'dungeon', 'ruins', 'night'] },
  creaks: { words: ['creak', 'creaks', 'creaking', 'creaky', 'groan', 'groaning', 'timber', 'beam'], fits: ['interior', 'tavern', 'castle', 'dungeon', 'water', 'ruins', 'camp'] },
  chains: { words: ['chain', 'chains', 'shackle', 'shackles', 'rattle', 'rattling', 'moan', 'moaning', 'whisper', 'whispers', 'sob', 'wail'], fits: ['dungeon', 'dark', 'ruins'] },
  thunder: { words: ['thunder', 'thunderclap', 'lightning'], fits: ['rain'] },
  gusts: { words: ['gust', 'gusts', 'whoosh', 'whistling'], fits: ['wind', 'mountain', 'snow', 'hills', 'desert'] },
  bells: { words: ['bell', 'bells', 'chime', 'chimes', 'gong', 'toll', 'tolling'], fits: ['temple', 'city', 'village'] },
  animals: {
    words: ['dog', 'dogs', 'bark', 'barking', 'horse', 'horses', 'neigh', 'whinny', 'rooster', 'cow', 'cows', 'moo', 'sheep', 'bleat', 'goat', 'goats', 'chicken', 'chickens', 'hen', 'hens', 'pig', 'pigs', 'cat', 'meow'],
    fits: ['village', 'plains', 'city', 'camp'],
  },
  crowd: {
    words: ['laugh', 'laughter', 'laughing', 'cheer', 'cheers', 'chatter', 'toast', 'clink', 'clinking', 'mug', 'mugs', 'tankard', 'burp', 'burps', 'cough', 'hiccup', 'applause'],
    fits: ['tavern', 'festive', 'city', 'village'],
  },
  fire: { words: ['crackle', 'crackling', 'ember', 'embers', 'campfire', 'bonfire', 'fireplace'], fits: ['camp', 'fire', 'tavern', 'interior'] },
  splashes: { words: ['splash', 'splashes', 'splashing', 'wave', 'waves', 'oar', 'oars', 'plop', 'ripple'], fits: ['water', 'swamp'] },
  rustle: { words: ['rustle', 'rustling', 'twig', 'twigs', 'branch', 'branches', 'leaves', 'snap', 'brush'], fits: ['forest', 'swamp', 'plains', 'hills'] },
  smithing: { words: ['hammer', 'hammering', 'anvil', 'smith', 'blacksmith', 'forge', 'saw', 'sawing', 'cart', 'wagon'], fits: ['city', 'village', 'castle'] },
  // Only fight soundscapes ask for these (fight sounds are skipped elsewhere).
  battle: {
    words: ['clash', 'clashing', 'sword', 'swords', 'arrow', 'arrows', 'volley', 'warcry', 'scream', 'screams', 'shout', 'shouts', 'war', 'drums'],
    fits: ['combat', 'boss'],
  },
  footsteps: { words: ['footstep', 'footsteps', 'steps', 'door', 'doors', 'knock', 'knocking'], fits: ['interior', 'castle', 'dungeon', 'tavern'] },
});

const CUE_INDEX = new Map();
for (const [category, cue] of Object.entries(CUES)) for (const word of cue.words) CUE_INDEX.set(word, category);

/**
 * Words that mark a sound as an event, a spell or a creature's action rather than background life:
 * "Acid Splash", "Blessing of the Raven Queen", "Skeleton Hiss", "Destroy Bronze Frog Statue".
 */
const EVENT_WORDS = new Set([
  'destroy', 'destroyed', 'statue', 'acid', 'blessing', 'bless', 'queen', 'king', 'holy', 'unholy', 'spell', 'cast', 'casting',
  'cure', 'wound', 'wounds', 'heal', 'healing', 'skeleton', 'zombie', 'ghoul', 'undead',
  'death', 'dies', 'die', 'dying', 'kill', 'explode', 'explosion', 'summon', 'summoning', 'curse', 'magic', 'magical',
  'potion', 'portal', 'teleport', 'transform', 'giant', 'monster', 'beast', 'dragon', 'demon', 'golem', 'troll', 'hellforge',
  'punch', 'impact', 'trap', 'shriek', 'roar', 'dimension', 'enter', 'enters', 'vault', 'blight',
]);

/** Which ambient cues a sound's own name mentions (none if it names an event). */
export function cuesIn(name) {
  const tokens = tokenize(name);
  if (tokens.some((t) => EVENT_WORDS.has(t))) return [];
  const found = new Set();
  for (const token of tokens) {
    const category = CUE_INDEX.get(token);
    if (category) found.add(category);
  }
  // A creaking door is an indoor sound, not a ship's timbers.
  if (found.has('creaks') && tokens.some((t) => t === 'door' || t === 'doors')) found.delete('creaks');
  return [...found];
}

/** "Creaking Door" and "Door Creaking Open" are the same effect for a listener. */
function similar(a, b) {
  const wa = new Set(a.split(' ').map((w) => w.replace(/(ing|s)$/, '')));
  const wb = new Set(b.split(' ').map((w) => w.replace(/(ing|s)$/, '')));
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / Math.min(wa.size, wb.size) >= 0.6;
}

const titleCase = (text) => text.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * What a soundscape is about, as tag weights: its name and tags count most, then its layers
 * (by their library tags when known), then its music.
 * @param {object} scape normalized soundscape
 * @param {(uuid: string) => object|null} lookup library item by uuid
 * @returns {Map<string, number>}
 */
export function soundscapeTagWeights(scape, lookup = () => null) {
  const weights = new Map();
  const add = (tags, weight) => {
    for (const tag of tags) weights.set(tag, Math.min(4, (weights.get(tag) ?? 0) + weight));
  };
  add(tagText(scape.name ?? '', ...(scape.tags ?? [])), 2);
  for (const layer of scape.layers ?? []) {
    if (layer.enabled === false) continue;
    add(lookup(layer.ref)?.tags ?? tagText(layer.name ?? '', layer.src ?? ''), 1);
  }
  const syr = scape.syrinscape ?? {};
  for (const entry of [syr.mood, ...(syr.layers ?? [])].filter(Boolean)) {
    add(lookup(`syrinscape:${entry.sid}`)?.tags ?? tagText(entry.name ?? ''), 1);
  }
  const music = lookup(scape.music?.trackUuid);
  if (music) add(music.tags, 0.5);
  return weights;
}

/**
 * Suggest spot effects for these tag weights.
 * Variants of one sound ("Owl 01", "Owl 02") become one effect that picks a variant each time.
 * Fight sounds are left out unless the soundscape is a fight. Each pick tries to cover something new.
 * @param {object[]} items library items
 * @param {Map<string, number>} weights from soundscapeTagWeights
 * @returns {Array<{name:string, srcs:string[], tags:string[], source:string, score:number}>}
 */
export function suggestSpotEffects(items, weights, { limit = 4, exclude = [] } = {}) {
  const has = (tag) => (weights.get(tag) ?? 0) > 0;
  if (![...weights.keys()].some((t) => SETTING_TAGS.has(t) && has(t))) return [];
  // (Cue places are checked per sound below; this just bails out early for "Untitled".)
  const fight = FIGHT_TAGS.some((t) => (weights.get(t) ?? 0) >= 1);
  const skip = new Set(exclude);
  const groups = new Map();
  for (const item of items) {
    if (item.kind !== 'sfx') continue;
    if (!fight && item.tags.some((t) => FIGHT_TAGS.includes(t))) continue;
    // It must name an ambient cue that belongs in this place or weather.
    const cues = cuesIn(item.name).filter((c) => CUES[c].fits.some(has));
    if (!cues.length) continue;
    const src = item.source === 'syrinscape' ? item.uuid : item.path;
    if (!src || skip.has(src)) continue;
    const base = variantBase(item.name);
    if (!base) continue;
    // The same effect often sits in several playlists: its copies become variants of one effect.
    const key = `${item.source === 'syrinscape' ? 's' : 'p'}|${base}`;
    const cueFit = cues.reduce((sum, c) => sum + CUES[c].fits.reduce((s2, t) => s2 + (weights.get(t) ?? 0), 0), 0);
    const tagFit = item.tags.reduce((sum, t) => sum + (weights.get(t) ?? 0), 0);
    const score = cueFit + 0.5 * tagFit;
    const group = groups.get(key) ?? {
      name: titleCase(base),
      base,
      srcs: [],
      tags: new Set(),
      cues: new Set(),
      source: item.source === 'syrinscape' ? 'syrinscape' : 'playlist',
      playlistName: item.playlistName ?? '',
      score: 0,
    };
    if (!group.srcs.includes(src)) group.srcs.push(src);
    item.tags.forEach((t) => group.tags.add(t));
    cues.forEach((c) => group.cues.add(c));
    group.score = Math.max(group.score, score);
    groups.set(key, group);
  }

  const pool = [...groups.values()];
  const chosen = [];
  const covered = new Set();
  const usedCues = new Set();
  const fromPlaylist = new Map();
  while (chosen.length < limit && pool.length) {
    let best = null;
    let bestValue = -Infinity;
    for (const group of pool) {
      if (chosen.some((c) => similar(c.base, group.base))) continue;
      const fresh = [...group.tags].filter((t) => has(t) && !covered.has(t)).length;
      const repeats = fromPlaylist.get(group.playlistName) ?? 0;
      // Two kinds of bird is less interesting than a bird and a frog.
      const sameCue = [...group.cues].every((c) => usedCues.has(c)) ? 3 : 0;
      // Fit first, then something new, then not all from one pack; a few variants beat a lone file.
      const value =
        group.score +
        0.5 * fresh -
        sameCue -
        1.5 * repeats +
        Math.min(group.srcs.length, 4) * 0.1 -
        (group.source === 'syrinscape' ? 0.05 : 0);
      if (value > bestValue || (value === bestValue && group.name < best.name)) {
        best = group;
        bestValue = value;
      }
    }
    if (!best) break;
    pool.splice(pool.indexOf(best), 1);
    chosen.push(best);
    best.tags.forEach((t) => covered.add(t));
    best.cues.forEach((c) => usedCues.add(c));
    fromPlaylist.set(best.playlistName, (fromPlaylist.get(best.playlistName) ?? 0) + 1);
  }
  return chosen.map((g) => ({
    name: g.name,
    srcs: g.srcs.slice(0, 12),
    tags: [...g.tags],
    cues: [...g.cues],
    source: g.source,
    score: g.score,
  }));
}
