import { LONG_SECONDS } from './constants.js';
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
  if (tokens.some((t) => t === 'door' || t === 'doors')) {
    // A creaking or squeaking door is an indoor sound, not a ship's timbers or a cave's bats.
    found.delete('creaks');
    found.delete('vermin');
  }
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
    if (!isShortEffect(item)) continue;
    if (!fight && item.tags.some((t) => FIGHT_TAGS.includes(t))) continue;
    // It must name an ambient cue that belongs in this place or weather.
    const cues = cuesIn(item.name).filter((c) => CUES[c].fits.some(has));
    if (!cues.length) continue;
    // Files play by path; Syrinscape and MGS sounds by their id.
    const src = item.path || item.uuid;
    if (!src || skip.has(src)) continue;
    const base = variantBase(item.name);
    if (!base) continue;
    // The same effect often sits in several playlists: its copies become variants of one effect.
    const key = `${item.source ?? 'p'}|${base}`;
    const cueFit = cues.reduce((sum, c) => sum + CUES[c].fits.reduce((s2, t) => s2 + (weights.get(t) ?? 0), 0), 0);
    const tagFit = item.tags.reduce((sum, t) => sum + (weights.get(t) ?? 0), 0);
    const score = cueFit + 0.5 * tagFit;
    const group = groups.get(key) ?? {
      name: titleCase(base),
      base,
      srcs: [],
      tags: new Set(),
      cues: new Set(),
      source: item.source ?? 'playlist',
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

/* -------------------------------------------- */
/*  Creatures on the scene                      */
/* -------------------------------------------- */

/** Words in creature names and traits that say nothing about how they sound. */
const CREATURE_NOISE = new Set([
  'the', 'and', 'of', 'elite', 'weak', 'young', 'adult', 'ancient', 'old', 'greater', 'lesser', 'giant', 'dire', 'small', 'medium',
  'large', 'huge', 'tiny', 'gargantuan', 'common', 'uncommon', 'rare', 'unique', 'npc', 'humanoid', 'human', 'mindless', 'evil', 'good',
  'chaotic', 'lawful', 'neutral', 'holy', 'unholy', 'leader', 'boss', 'captain', 'chief', 'warrior', 'scout', 'guard', 'soldier',
  'brute', 'champion', 'minion', 'swarm', 'pack', 'mount', 'companion', 'familiar', 'amphibious', 'aquatic', 'earth', 'air', 'water',
  'fire', 'cold', 'electricity', 'acid', 'poison', 'sonic', 'mental', 'spirit', 'incorporeal', 'summoned', 'troop', 'hazard', 'trap',
  // Kinds too broad to say how something sounds ("animal" would match a spell named Animal Friendship).
  'animal', 'animals', 'beast', 'beasts', 'creature', 'creatures', 'monster', 'monstrosity', 'construct', 'magical', 'mythic', 'character',
  'level', 'enormous', 'tear', 'lord', 'lords', 'lady', 'king', 'queen', 'sir', 'master', 'hunting', 'riding', 'war',
  // Colours and places in names ("Black Tear Cutthroat", "Bog Strider") aren't what something sounds like.
  'black', 'white', 'red', 'blue', 'green', 'gold', 'golden', 'silver', 'bronze', 'brass', 'copper', 'grey', 'gray', 'dark', 'shadowy',
  'bog', 'swamp', 'hill', 'hills', 'forest', 'river', 'sea', 'stone', 'iron', 'blood', 'frost', 'storm', 'night', 'moon', 'sun',
  // People: a noble or a guard shouldn't bark like a soldier in a war soundset.
  'elf', 'elves', 'dwarf', 'dwarves', 'halfling', 'gnome', 'aiuvarin', 'dromaar', 'half', 'tiefling', 'nephilim', 'catfolk', 'kitsune',
]);

/** Sounds a creature makes. A one-shot named only for its noise counts when its soundset names the creature. */
const VOCAL_WORDS = new Set([
  'growl', 'growls', 'growling', 'howl', 'howls', 'howling', 'roar', 'roars', 'roaring', 'snarl', 'snarls', 'snarling', 'hiss', 'hisses',
  'hissing', 'screech', 'screeches', 'screeching', 'shriek', 'shrieks', 'cackle', 'cackles', 'cackling', 'laugh', 'laughs', 'laughter',
  'grunt', 'grunts', 'squeal', 'squeals', 'chitter', 'chittering', 'click', 'clicks', 'clicking', 'call', 'calls', 'cry', 'cries',
  'moan', 'moans', 'groan', 'groans', 'wail', 'wails', 'whisper', 'whispers', 'bellow', 'bellows', 'snort', 'snorts', 'bark', 'barks',
  'yelp', 'yelps', 'croak', 'croaks', 'buzz', 'buzzing', 'chant', 'chants', 'chanting', 'taunt', 'taunts', 'breathing',
  'footsteps', 'steps', 'wings', 'flap', 'flapping', 'slither', 'slithering', 'skitter', 'skittering', 'scuttle', 'vocal', 'vocals', 'voice',
]);

/** Sounds of a creature fighting or dying: fine in a fight, wrong as background. */
/** Sounds of flight: wings and buzzing fit only creatures that fly. */
const FLIGHT_WORDS = new Set(['fly', 'flies', 'flyby', 'flying', 'buzz', 'buzzing', 'wing', 'wings', 'flap', 'flapping', 'flutter', 'swoop']);
/** Words that say a creature flies (its name, traits or kin). */
const FLYERS = new Set(['fly', 'buzz', 'wing', 'winged', 'flying', 'bee', 'wasp', 'hornet', 'mosquito', 'bat', 'bird', 'hawk', 'crow', 'raven', 'owl', 'eagle', 'vulture', 'harpy', 'dragon', 'wyvern', 'drake', 'pegasus', 'griffon', 'gryphon', 'roc', 'sprite', 'pixie', 'fairy', 'imp', 'mephit', 'gargoyle', 'insect', 'swarm', 'air']);

const STRIKE_WORDS = new Set([
  'attack', 'attacks', 'bite', 'bites', 'claw', 'claws', 'slash', 'swing', 'hit', 'hits', 'impact', 'punch', 'kick', 'stab', 'death',
  'dies', 'die', 'dying', 'killed', 'hurt', 'pain', 'injured', 'spell', 'cast', 'casting', 'explode', 'explosion', 'charge', 'stomp',
  // Spells and magic named after creatures aren't the creature.
  'summon', 'summoning', 'charm', 'friendship', 'speak', 'polymorph', 'shape', 'shapechange', 'wild', 'form', 'conjure', 'transformation',
  'destroy', 'destroyed', 'statue', 'candy', 'breath', 'weapon', 'acid', 'magic', 'dust', 'teleport', 'teleportation', 'ring', 'sprinkle', 'trap', 'blast', 'beam', 'bolt', 'ray',
]);

/**
 * PF2e traits and creatures, and the names their sounds go by elsewhere (Syrinscape is made for
 * D&D): a "boggard" croaks like a frog, a "fiend" growls like a demon or devil.
 */
export const CREATURE_KIN = Object.freeze({
  undead: ['zombie', 'skeleton', 'ghoul', 'ghost', 'wraith', 'specter', 'spectre', 'lich', 'mummy', 'vampire', 'banshee', 'undead'],
  zombie: ['zombie', 'undead'],
  skeleton: ['skeleton', 'bone', 'undead'],
  skeletal: ['skeleton', 'bone', 'undead'],
  ghost: ['ghost', 'spirit', 'specter', 'spectre', 'wraith', 'banshee', 'phantom'],
  incorporeal: ['ghost', 'wraith', 'specter', 'spectre', 'phantom'],
  fiend: ['demon', 'devil', 'fiend', 'imp'],
  demon: ['demon', 'fiend'],
  devil: ['devil', 'fiend', 'imp'],
  daemon: ['demon', 'fiend'],
  dragon: ['dragon', 'wyrm', 'drake', 'wyvern'],
  drake: ['drake', 'dragon', 'wyvern'],
  giant: ['giant', 'ogre', 'troll', 'cyclops'],
  troll: ['troll'],
  ogre: ['ogre'],
  boggard: ['frog', 'toad', 'croak', 'bullfrog', 'lizardfolk'],
  lizardfolk: ['lizardfolk', 'lizard', 'hiss'],
  iruxi: ['lizardfolk', 'lizard'],
  gnoll: ['gnoll', 'hyena'],
  kholo: ['gnoll', 'hyena'],
  goblin: ['goblin'],
  hobgoblin: ['hobgoblin', 'goblin'],
  bugbear: ['bugbear', 'goblin'],
  kobold: ['kobold'],
  orc: ['orc'],
  mitflit: ['gremlin', 'goblin'],
  gremlin: ['gremlin'],
  fey: ['fairy', 'faerie', 'pixie', 'sprite', 'fey', 'dryad', 'nymph'],
  sprite: ['pixie', 'sprite', 'fairy'],
  leshy: ['plant', 'treant', 'dryad', 'leaf'],
  plant: ['plant', 'vine', 'treant'],
  ooze: ['ooze', 'slime', 'jelly', 'pudding'],
  elemental: ['elemental'],
  aberration: ['aberration', 'beholder'],
  ghoul: ['ghoul', 'ghast', 'undead'],
  werecreature: ['werewolf', 'wolf', 'howl'],
  wolf: ['wolf', 'howl', 'warg'],
  worg: ['wolf', 'warg', 'worg'],
  bear: ['bear'],
  boar: ['boar', 'pig'],
  spider: ['spider', 'skitter'],
  centipede: ['centipede', 'skitter', 'scuttle', 'chitter'],
  scorpion: ['scorpion', 'skitter', 'chitter'],
  beetle: ['beetle', 'chitter'],
  ant: ['ant', 'chitter'],
  wasp: ['wasp', 'bee', 'buzz', 'insect'],
  vermin: ['rat', 'skitter', 'squeak'],
  worm: ['worm', 'slither'],
  insect: ['insect', 'swarm', 'buzz'],
  bird: ['bird', 'hawk', 'crow', 'raven'],
  bat: ['bat'],
  rat: ['rat', 'squeak'],
  snake: ['snake', 'serpent', 'hiss'],
  serpentfolk: ['snake', 'serpent', 'hiss'],
  owlbear: ['owlbear', 'owl', 'bear'],
  cultist: ['cultist', 'chant', 'chanting'],
  hag: ['hag', 'witch', 'cackle'],
  harpy: ['harpy'],
  centaur: ['centaur', 'horse'],
  horse: ['horse'],
  cat: ['cat', 'lion', 'tiger', 'panther'],
  griffon: ['griffon', 'griffin'],
  wyvern: ['wyvern', 'dragon'],
  bandit: ['bandit', 'brigand', 'thug'],
  // Few sound sets name these; they go by their nearest kin.
  hydra: ['hydra', 'dragon', 'wyvern'],
  behir: ['behir', 'dragon', 'wyvern'],
  linnorm: ['linnorm', 'dragon', 'wyrm'],
});

/** Sound like a dragon, but have no wings to beat. */
const GROUNDED = new Set(['hydra', 'behir']);

/**
 * Rows Sounder got after 0.1.24. "Link a word" used to save such a word linked to itself, which
 * says nothing more than the name does: that must not hide the row it has now.
 */
const LATER_ROWS = new Set(['hydra', 'behir', 'linnorm']);
export const isEmptyLink = (key, words) => LATER_ROWS.has(key) && words.length === 1 && words[0] === key;

/** The built-in rows with the GM's own on top; an empty list hides a built-in row. */
export function mergeKin(own = {}) {
  const out = { ...CREATURE_KIN };
  for (const [word, list] of Object.entries(own ?? {})) {
    const key = String(word).trim().toLowerCase();
    if (!key) continue;
    const words = (Array.isArray(list) ? list : String(list).split(','))
      .map((w) => String(w).trim().toLowerCase())
      .filter(Boolean);
    if (isEmptyLink(key, words)) continue;
    if (words.length) out[key] = words;
    else delete out[key];
  }
  return out;
}

/**
 * What a creature is, in any game system: its type, subtype and traits wherever the system keeps
 * them (PF2e and SF2e traits, D&D 5e "fiend (demon)", plain string fields elsewhere).
 * @param {object} system an actor's system data
 * @returns {string[]}
 */
export function systemTraits(system = {}) {
  const out = new Set();
  const take = (value) => {
    if (!value) return;
    if (typeof value === 'string') {
      for (const part of value.split(/[,;/()]+/)) if (part.trim()) out.add(part.trim().toLowerCase());
    } else if (Array.isArray(value) || value instanceof Set) {
      for (const v of value) take(typeof v === 'object' ? (v?.value ?? v?.label ?? v?.name) : v);
    } else if (typeof value === 'object') {
      take(value.value);
      take(value.subtype);
      take(value.custom);
    }
  };
  take(system.traits?.value);
  take(system.details?.type);
  take(system.details?.creatureType);
  take(system.details?.race);
  take(system.details?.ancestry?.name ?? system.details?.ancestry);
  take(system.creatureType);
  take(system.type);
  take(system.race);
  take(system.species);
  return [...out].filter((t) => t.length < 40);
}

/** "wolves" and "wolf", "goblins" and "goblin" are one creature. */
export const creatureStem = (word) => {
  const w = String(word).toLowerCase();
  if (w.length > 4 && w.endsWith('ves')) return `${w.slice(0, -3)}f`;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};

/**
 * What the creatures on a scene could sound like, as stems of their names and traits.
 * @param {Array<{name?: string, traits?: string[]}>} creatures
 * Traits come first: they say what a creature is, a name can be flavour ("Old Mother Wolf"). A word
 * straight from a trait beats one it implies, and a narrow trait ("incorporeal": ghost, wraith)
 * beats a broad one ("undead": every kind of dead).
 * @returns {Map<string, {label: string, trait: boolean, weight: number}>}
 */
export function creatureWords(creatures, kin = CREATURE_KIN) {
  const words = new Map();
  // `family`: the word came only through a link naming a whole family of creatures (undead: zombie,
  // vampire, mummy...). It still fits general sounds, but not another member's own voice.
  // `grounded`: only linked from a creature without wings.
  const add = (word, trait = false, weight = 1, family = false, grounded = false) => {
    const stem = creatureStem(word);
    const had = words.get(stem);
    if (!had) words.set(stem, { label: titleCase(stem), trait, weight, family, grounded });
    else {
      had.trait ||= trait;
      had.weight = Math.max(had.weight, weight);
      had.family &&= family;
      had.grounded &&= grounded;
    }
  };
  // A family lists several creatures that have rows of their own (undead: zombie, skeleton, ghoul, ghost...);
  // a boggard's row (frog, toad, croak) only says what one creature sounds like.
  const rows = new Set(Object.keys(kin).map(creatureStem));
  const isFamily = (list, key) => new Set(list.map(creatureStem).filter((w) => rows.has(w) && w !== creatureStem(key ?? ''))).size >= 3;
  // Implied words count less the more of them a row lists.
  const kinWeight = (list, trait) => (trait ? 1 : 0.5) * (list.length <= 6 ? 1.5 : 1);
  for (const creature of creatures) {
    const { name } = creature;
    let traits = creature.traits ?? [];
    // "Ezren (Level 5)": what's in brackets is a note, not the creature.
    // People with a fey or spirit ancestry (gnomes) are still people: no pixie dust for them.
    if (traits.some((t) => ['humanoid', 'human'].includes(String(t).toLowerCase()))) {
      traits = traits.filter((t) => !['fey', 'spirit'].includes(String(t).toLowerCase()));
    }
    const nameWords = tokenize(String(name ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
    const traitWords = traits.flatMap((t) => tokenize(t));
    const kinOf = (word) => kin[creatureStem(word)] ?? kin[word] ?? [];
    const vague = (word) => word.length < 3 || CREATURE_NOISE.has(word) || /\d/.test(word);
    // A row can name a whole creature or trait ("mi-go", "swamp thing"), not only one word of it.
    for (const [phrase, trait] of [[name, false], ...traits.map((t) => [t, true])]) {
      const key = String(phrase ?? '').trim().toLowerCase();
      const list = key ? (kin[key] ?? []) : [];
      // Still below the creature's own word: a Wolf's howl, before any howl.
      list.forEach((w) => add(w, trait, Math.min(kinWeight(list, trait) + 0.5, trait ? 1.9 : 0.9), isFamily(list, key), GROUNDED.has(key)));
    }
    for (const word of nameWords) {
      // In a name, "giant" is a size ("Giant Rat"); as a trait it's what the creature is.
      if (vague(word)) continue;
      add(word, false, 1);
      const list = kinOf(word);
      list.forEach((w) => add(w, false, kinWeight(list, false), isFamily(list, word), GROUNDED.has(creatureStem(word))));
    }
    for (const word of traitWords) {
      const list = kinOf(word);
      list.forEach((w) => add(w, true, kinWeight(list, true), isFamily(list, word)));
      // A trait the name says too ("Kobold Warrior", kobold) is what the creature is above its other traits.
      if (!vague(word)) add(word, true, nameWords.includes(word) ? 2.5 : 2);
    }
  }
  // Trait words first, so they lead wherever the words are listed.
  return new Map([...words].sort((a, b) => Number(b[1].trait) - Number(a[1].trait) || b[1].weight - a[1].weight));
}

/**
 * Spot effects voiced by the creatures on the scene: their growls, calls and footsteps, from
 * playlists and Syrinscape alike. A one-shot counts when its name names the creature, or when its
 * soundset does and its name is a creature noise ("Growl 2" in a Syrinscape "Wolves" set).
 * Fight sounds (bites, deaths) are left out unless it's a fight.
 * @param {object[]} items library items
 * @param {Map<string, string>} words from creatureWords
 * @returns {Array<{name:string, srcs:string[], creature:string, source:string}>}
 */
/**
 * An effect that is as short as one should be. A song in a soundboard playlist is filed as an effect,
 * and its title can name a creature ("Fey Dreams"): its measured length gives it away. A sound
 * Sounder hasn't listened to yet has no length and stays in.
 */
const isShortEffect = (item) => item.kind === 'sfx' && !(item.duration >= LONG_SECONDS);

/** Kinds broad enough to describe many creatures ("Undead Dragon Roar" is undead, but a dragon's). */
const BROAD_KINDS = new Set([
  'undead', 'fiend', 'demon', 'devil', 'fey', 'beast', 'animal', 'insect', 'elemental', 'spirit', 'swarm', 'monster', 'creature',
  'aberration', 'construct', 'giant', 'humanoid', 'ooze', 'plant', 'celestial', 'ghost', 'vermin', 'bird', 'reptile', 'amphibian',
]);
let specificNames = null;
/** Every creature named in the kin table ("dragon", "wolf", "kobold"): words that make a sound someone's. */
function creatureNouns() {
  if (specificNames) return specificNames;
  // Plus names sound libraries use that no row lists (or spell their own way).
  specificNames = new Set(['spectre', 'specter', 'spector', 'succubus', 'incubus', 'banshee', 'lich', 'vampire', 'werewolf', 'mummy', 'skeleton', 'zombie', 'ghoul', 'wraith', 'kraken', 'mammoth', 'cyclops', 'minotaur', 'centaur', 'harpy', 'medusa', 'basilisk', 'hydra', 'treant', 'dryad', 'golem'].map(creatureStem));
  for (const [key, list] of Object.entries(CREATURE_KIN)) {
    for (const w of [key, ...list]) {
      for (const t of tokenize(w)) if (!VOCAL_WORDS.has(t) && !BROAD_KINDS.has(t) && !CREATURE_NOISE.has(t)) specificNames.add(creatureStem(t));
    }
  }
  return specificNames;
}

/**
 * Effects with their words read once per library: a word index, so a creature looks only at the sounds
 * that share one of its words instead of reading all of a 30,000-sound library on every refresh.
 */
const prepared = new WeakMap();
function prepareEffects(items) {
  let ready = prepared.get(items);
  if (ready) return ready;
  const entries = [];
  const index = new Map();
  const note = (stem, i) => {
    const list = index.get(stem);
    if (!list) index.set(stem, [i]);
    else if (list.at(-1) !== i) list.push(i);
  };
  const setWords = new Map();
  for (const item of items) {
    if (!isShortEffect(item)) continue;
    const i = entries.length;
    const tokens = tokenize(item.name);
    const vocal = tokens.some((t) => VOCAL_WORDS.has(t));
    entries.push({ item, tokens, vocal });
    for (const t of tokens) if (!CREATURE_NOISE.has(t)) note(creatureStem(t), i);
    // A voice can also belong to its soundset's creature ("Growl 2" in "Wolves of the North").
    if (vocal && item.playlistName) {
      const key = item.playlistName;
      if (!setWords.has(key)) setWords.set(key, tokenize(key));
      for (const t of setWords.get(key)) if (!CREATURE_NOISE.has(t)) note(creatureStem(t), i);
    }
  }
  ready = { entries, index };
  prepared.set(items, ready);
  return ready;
}

export function suggestCreatureEffects(items, words, { limit = 2, exclude = [], fight = false } = {}) {
  if (!words.size) return [];
  const nouns = creatureNouns();
  const skip = new Set(exclude);
  const flies = [...words].some(([w, { grounded }]) => !grounded && (FLYERS.has(w) || FLYERS.has(creatureStem(w))));
  const groups = new Map();
  const { entries, index } = prepareEffects(items);
  // Only sounds sharing a word with the creature can match; in library order, as before.
  const hits = new Set();
  for (const w of words.keys()) for (const i of index.get(w) ?? []) hits.add(i);
  for (const i of [...hits].sort((a, b) => a - b)) {
    const { item, tokens } = entries[i];
    if (!fight && tokens.some((t) => STRIKE_WORDS.has(t))) continue;
    // A centipede doesn't buzz past: wings and flybys only for creatures that fly.
    if (!flies && tokens.some((t) => FLIGHT_WORDS.has(t))) continue;
    // The best of its words: "Bog Mummy" is a mummy (a trait), not a bog (a name).
    const best = (list) =>
      list
        .filter((t) => !CREATURE_NOISE.has(t))
        .map(creatureStem)
        .filter((s) => words.has(s))
        .sort((a, b) => words.get(b).weight + 3 * words.get(b).trait - (words.get(a).weight + 3 * words.get(a).trait))[0];
    const own = best(tokens);
    // A sound that names another creature is that creature's: a Shadow (undead) gets no "Undead Dragon Roar".
    // A family link (undead) doesn't make another member's voice ("Vampire Taunt") a Bog Mummy's.
    if (tokens.some((t) => nouns.has(creatureStem(t)) && (!words.has(creatureStem(t)) || words.get(creatureStem(t)).family))) continue;
    const vocal = tokens.some((t) => VOCAL_WORDS.has(t));
    const fromSet = !own && vocal ? best(tokenize(item.playlistName ?? '')) : null;
    const creature = own ?? fromSet;
    if (!creature) continue;
    // A word from a name alone ("Aldori") is weak evidence: the sound must be a voice, or named for little else.
    if (!words.get(creature).trait && !vocal && tokens.filter((t) => t.length > 2).length > 2) continue;
    // Files play by path; Syrinscape and MGS sounds by their id.
    const src = item.path || item.uuid;
    if (!src || skip.has(src)) continue;
    const base = variantBase(item.name) || creature;
    const key = `${creature}|${item.source ?? 'p'}|${base}`;
    const group = groups.get(key) ?? {
      name: own ? titleCase(base) : `${words.get(creature).label} ${titleCase(base)}`,
      creature,
      srcs: [],
      uuids: [],
      source: item.source ?? 'playlist',
      // What its traits say it is beats its name; its voice beats a sound that just mentions it.
      score: (words.get(creature).trait ? 3 : 0) + 2 * words.get(creature).weight + (vocal ? 2 : 0) + (own ? 1 : 0),
    };
    if (!group.srcs.includes(src)) {
      group.srcs.push(src);
      group.uuids.push(item.uuid);
    }
    groups.set(key, group);
  }
  // Best first, one per creature before any creature gets a second.
  const ranked = [...groups.values()].sort((a, b) => b.score - a.score || b.srcs.length - a.srcs.length || a.name.localeCompare(b.name));
  const out = [];
  const per = new Map();
  const used = new Set();
  for (const round of [1, 2]) {
    while (out.length < limit) {
      const open = ranked.filter((g) => !out.includes(g) && (per.get(g.creature) ?? 0) < round);
      if (!open.length) break;
      // Among equally good sounds, one from a source not used yet, and the table's own files before Syrinscape.
      const best = open.filter((g) => g.score === open[0].score);
      const g = best.find((b) => !used.has(b.source) && b.source !== 'syrinscape') ?? best.find((b) => !used.has(b.source)) ?? best[0];
      per.set(g.creature, (per.get(g.creature) ?? 0) + 1);
      used.add(g.source);
      out.push(g);
    }
  }
  return out.map((g) => ({ name: g.name, srcs: g.srcs.slice(0, 12), uuids: g.uuids.slice(0, 12), creature: g.creature, source: g.source }));
}
