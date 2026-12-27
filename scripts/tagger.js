/**
 * Pure text -> tag and kind classification for audio tracks and scenes.
 * Tags come from names, folder names and file paths, so installed packs work without setup.
 */

/** tag -> keywords. A keyword of 5+ letters also matches longer words that start with it. */
export const VOCAB = Object.freeze({
  // Places
  forest: ['forest', 'wood', 'woods', 'woodland', 'grove', 'glade', 'jungle', 'thicket', 'orchard', 'sycamore', 'narlmarches', 'greenbelt'],
  swamp: ['swamp', 'marsh', 'bog', 'fen', 'mire', 'frog', 'hooktongue', 'bayou'],
  plains: ['plains', 'plain', 'field', 'fields', 'meadow', 'grassland', 'prairie', 'farm', 'rural', 'dunsward', 'radish', 'furrows'],
  hills: ['hill', 'hills', 'highland', 'kamelands', 'moor'],
  mountain: ['mountain', 'peak', 'pass', 'cliff', 'canyon', 'hoodoo', 'tors', 'summit'],
  cave: ['cave', 'cavern', 'cavernous', 'mine', 'grotto', 'dripping', 'underground', 'underdark', 'den', 'lair', 'burrow'],
  dungeon: ['dungeon', 'prison', 'cell', 'sewer', 'crypt', 'tomb', 'vault', 'catacomb', 'labyrinth'],
  ruins: ['ruin', 'ruins', 'crumbled', 'abandoned', 'collapsed'],
  city: ['city', 'town', 'urban', 'street', 'market', 'square', 'capital', 'metropolis', 'pitax', 'restov', 'crowd', 'docks'],
  village: ['village', 'hamlet', 'waystation', 'tradingpost', 'outpost', 'crossing', 'settlement'],
  tavern: ['tavern', 'inn', 'pub', 'bard', 'lute', 'alehouse'],
  castle: ['castle', 'keep', 'fort', 'fortress', 'throne', 'palace', 'citadel', 'stronghold'],
  temple: ['temple', 'church', 'shrine', 'abbey', 'sanctum', 'choir', 'cathedral', 'chapel', 'monastery', 'chant', 'chants', 'monk', 'monks', 'prayer'],
  water: ['sea', 'ocean', 'lake', 'river', 'coast', 'beach', 'harbor', 'harbour', 'waterfall', 'falls', 'stream', 'water', 'shore', 'pond', 'ship'],
  camp: ['camp', 'campfire', 'bonfire', 'campsite', 'lodge'],
  snow: ['snow', 'frost', 'frozen', 'cold', 'colder', 'winter', 'permafrost', 'blizzard', 'arctic', 'tundra'],
  desert: ['desert', 'sand', 'dune', 'dunes', 'arid'],
  fey: ['fey', 'firstworld', 'extradimensional', 'dream', 'dreams', 'portal', 'faerie', 'fairy', 'nyrissa', 'thousandbreaths'],
  interior: ['interior', 'room', 'house', 'mansion', 'library', 'shack', 'cabin', 'hut', 'manor', 'hall'],
  // Weather and time
  rain: ['rain', 'rainy', 'storm', 'thunder', 'drizzle', 'downpour'],
  wind: ['wind', 'windy', 'gale', 'breeze', 'howling'],
  night: ['night', 'nocturnal', 'moon', 'moonlight', 'crickets', 'owl', 'insects', 'midnight'],
  day: ['day', 'dawn', 'morning', 'birds', 'birdsong', 'sunny', 'daytime'],
  fire: ['fire', 'fireplace', 'lava', 'burning', 'burnt', 'forge', 'flames', 'hearth'],
  // Moods
  combat: ['combat', 'battle', 'fight', 'action', 'attack', 'war', 'siege', 'skirmish', 'battlefield', 'clash', 'ambush'],
  boss: ['boss', 'epic', 'titan', 'climax', 'showdown', 'finale'],
  tension: ['tension', 'tense', 'uneasy', 'suspense', 'stealth', 'danger', 'creeping', 'sneak', 'anxious', 'ominous'],
  calm: ['calm', 'peaceful', 'quiet', 'gentle', 'serene', 'rest', 'relax', 'lullaby', 'tranquil', 'garden', 'gardens', 'zen'],
  dark: ['dark', 'evil', 'horror', 'haunted', 'undead', 'demon', 'demonic', 'sinister', 'shadow', 'curse', 'cursed', 'hateful', 'blood', 'grim'],
  mystery: ['mystery', 'mysterious', 'enigma', 'secret', 'arcane', 'magic', 'magical', 'eldritch', 'ancient'],
  sad: ['sad', 'sorrow', 'bittersweet', 'loss', 'mourning', 'lament', 'funeral', 'defeat', 'melancholy'],
  heroic: ['heroic', 'bold', 'triumph', 'victory', 'glory', 'adventure', 'march', 'hero', 'valor'],
  festive: ['festival', 'celebration', 'feast', 'party', 'dance', 'jig', 'merry', 'guests', 'revel'],
  travel: ['travel', 'journey', 'road', 'explore', 'exploration', 'wander', 'overworld'],
});

export const TAG_GROUPS = Object.freeze({
  place: ['forest', 'swamp', 'plains', 'hills', 'mountain', 'cave', 'dungeon', 'ruins', 'city', 'village', 'tavern', 'castle', 'temple', 'water', 'camp', 'snow', 'desert', 'fey', 'interior'],
  weather: ['rain', 'wind', 'night', 'day', 'fire'],
  mood: ['combat', 'boss', 'tension', 'calm', 'dark', 'mystery', 'sad', 'heroic', 'festive', 'travel'],
});

const EXACT = new Map();
const PREFIX = [];
for (const [tag, words] of Object.entries(VOCAB)) {
  for (const word of words) {
    if (!EXACT.has(word)) EXACT.set(word, new Set());
    EXACT.get(word).add(tag);
    if (word.length >= 5) PREFIX.push([word, tag]);
  }
}

/** Words that look like tags but describe the file, not the place ("battlemaps/forest.webp"). */
const STOP = new Set(['battlemap', 'battlemaps', 'battlemat', 'battlemats', 'map', 'maps', 'tile', 'tiles', 'token', 'tokens']);

/** Words that start like a tag keyword but mean something else ("morningstar" is a weapon, not a morning). */
const FALSE_FRIENDS = new Set(['morningstar', 'morningstars', 'nightstick', 'nightsticks', 'sunblade', 'firearm', 'firearms', 'stormbringer']);

/**
 * Hebrew place and mood words (scene and soundscape names in Hebrew worlds). Whole words, matched
 * after taking off up to two attached prefixes: "במערה", "ומנהרת", "שבחורבות".
 */
export const HEBREW = Object.freeze({
  cave: ['מערה', 'מערת', 'מערות', 'מנהרה', 'מנהרת', 'מנהרות', 'מחילה', 'מחילת', 'מחילות', 'מכרה', 'מכרות', 'מאורה', 'מאורת', 'מעמקים', 'תת-קרקעי'],
  dungeon: ['צינוק', 'צינוקות', 'כלא', 'מרתף', 'מרתפי', 'מרתפים', 'קבר', 'קברים', 'קברי', 'קריפטה', 'מבוך'],
  ruins: ['חורבה', 'חורבות', 'חורבת', 'הריסות', 'נטוש', 'נטושה'],
  forest: ['יער', 'יערות', 'חורש', 'חורשה', 'חורשת'],
  swamp: ['ביצה', 'ביצות', 'ביצת', 'טובעני', 'טובענית'],
  water: ['נהר', 'אגם', 'ים', 'חוף', 'מפל', 'נחל', 'ספינה', 'נמל', 'מעיין', 'אי'],
  mountain: ['הר', 'הרים', 'הרי', 'צוק', 'צוקים', 'פסגה', 'פסגת', 'מעבר'],
  hills: ['גבעה', 'גבעות', 'גבעת'],
  plains: ['מישור', 'מישורים', 'שדה', 'שדות', 'ערבה', 'ערבות', 'אחו', 'חווה'],
  city: ['עיר', 'עירוני', 'שוק', 'רחוב', 'בירה', 'בירת'],
  village: ['כפר', 'כפרי', 'כפרים', 'יישוב', 'מאחז', 'עמדת'],
  tavern: ['פונדק', 'מסבאה', 'מסבאת', 'מרזח'],
  castle: ['טירה', 'טירת', 'מבצר', 'מבצרי', 'ארמון', 'מצודה', 'מצודת', 'כס'],
  temple: ['מקדש', 'היכל', 'כנסיה', 'כנסייה', 'מנזר', 'מזבח'],
  camp: ['מחנה', 'מדורה', 'מאהל'],
  snow: ['שלג', 'קרח', 'קפוא', 'קפואה'],
  fey: ['פיות', 'פיה', 'קסום', 'קסומה'],
  interior: ['בית', 'חדר', 'אולם', 'אחוזה', 'בקתה', 'צריף', 'ספרייה'],
  night: ['לילה', 'ליל'],
  rain: ['גשם', 'סערה', 'סערת', 'סוער', 'סוערת', 'רעם'],
  fire: ['אש', 'להבות', 'לבה', 'בוער', 'בוערת'],
  combat: ['קרב', 'מלחמה', 'מארב', 'מצור'],
  dark: ['אופל', 'רדוף', 'רדופה', 'מקולל', 'מקוללת', 'אפל', 'אפלה'],
  sad: ['עצוב', 'אבל'],
});
const HEBREW_WORDS = new Map();
for (const [tag, words] of Object.entries(HEBREW)) {
  for (const word of words) {
    if (!HEBREW_WORDS.has(word)) HEBREW_WORDS.set(word, new Set());
    HEBREW_WORDS.get(word).add(tag);
  }
}
const HEBREW_PREFIX = /^[הבולמשכ]/;

/** Tags of one Hebrew word, trying it with up to two leading prefix letters taken off. */
function hebrewTags(token) {
  for (let word = token, i = 0; i <= 2 && word.length >= 2; i++) {
    const tags = HEBREW_WORDS.get(word);
    if (tags) return tags;
    if (!HEBREW_PREFIX.test(word)) break;
    word = word.slice(1);
  }
  return null;
}

const isHebrew = (token) => /[\u0590-\u05ff]/.test(token);

export function tokenize(text) {
  return String(text ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bmorning[\s_-]+stars?\b/g, 'morningstar')
    .replace(/[\u0591-\u05c7]/g, '') // Hebrew vowel points
    .split(/[^a-z\u05d0-\u05ea-]+|(?<=[a-z])-|-(?=[a-z])/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP.has(t) && !FALSE_FRIENDS.has(t));
}

/** All tags a piece of text mentions. */
export function tagText(...texts) {
  const tags = new Set();
  for (const token of texts.flatMap(tokenize)) {
    if (isHebrew(token)) {
      for (const tag of hebrewTags(token) ?? []) tags.add(tag);
      continue;
    }
    // Singular forms too: "caves" -> "cave", "marshes" -> "marsh".
    for (const form of [token, token.replace(/es$/, ''), token.replace(/s$/, '')]) {
      for (const tag of EXACT.get(form) ?? []) tags.add(tag);
    }
    if (token.length >= 6) {
      for (const [word, tag] of PREFIX) if (token.startsWith(word)) tags.add(tag);
    }
  }
  return tags;
}

/** Words that say nothing about the sound inside ("Music", "Vol", "The"). */
const FILLER = new Set([
  'the', 'an', 'of', 'for', 'and', 'to', 'in', 'at', 'on', 'by', 'from', 'with',
  'music', 'musics', 'sound', 'sounds', 'sfx', 'audio', 'ambience', 'ambiences', 'ambient', 'playlist', 'playlists',
  'track', 'tracks', 'theme', 'themes', 'environment', 'environments', 'general', 'misc', 'vol', 'volume', 'pack', 'part', 'chapter', 'book', 'loop', 'loops', 'looped',
]);

/**
 * A folder named like a label ("Combat", "Boss Fights", "Swamp") describes its contents.
 * A folder named like a title ("8. War of the River Kings") is a chapter of a story, and its words
 * describe the story, not every track in it.
 */
export function isLabelName(text) {
  const words = tokenize(text);
  // "The Battle for Tatzlford", "Seeds of Ruin": joining words make it a title.
  if (words.some((t) => TITLE_WORDS.has(t))) return false;
  return words.filter((t) => !FILLER.has(t)).length <= 2;
}

const TITLE_WORDS = new Set(['the', 'of', 'for', 'from', 'to', 'at', 'on', 'by', 'with', 'into', 'against', 'under', 'beyond']);

/**
 * Tags for one track, weighing where each word comes from:
 * - the track's own name, file name, playlist name and description always count;
 * - label-like folders and file directories ("Combat", "Swamp Ambience") count;
 * - title-like folders ("8. War of the River Kings") add nothing: they name a story chapter.
 * @param {{own?: string[], folders?: string[]}} sources
 */
export function tagTrack({ own = [], folders = [] } = {}) {
  const tags = tagText(...own);
  for (const folder of folders) {
    if (!isLabelName(folder)) continue;
    for (const tag of tagText(folder)) tags.add(tag);
  }
  return tags;
}

/** Apply a GM's hand-picked tags over the automatic ones. */
export function withTagOverride(item, overrides) {
  const custom = overrides?.[item.uuid];
  if (!Array.isArray(custom)) return item;
  return { ...item, autoTags: item.tags, tags: [...custom], customTags: true, search: `${item.search} ${custom.join(' ')}` };
}

/** The file's path calls it music. */
export const saysMusic = (path) => /(^|[/_-])(songs?|ost|soundtrack|themes?)([/_-]|$)|music/.test(String(path).toLowerCase());

/** Shorter than this (seconds) is an effect, not something to play under a scene. */
const EFFECT_SECONDS = 10;

/**
 * The kind of a track called music only because nothing said otherwise, once it was heard: a crowd,
 * a stream or a tavern is ambience, and something very short is an effect.
 * @param {{kind: string, path: string, repeat?: boolean}} item
 * @param {{duration: number|null, noise: boolean}} heard
 */
export function heardKind({ kind, path, repeat = false }, { duration, noise }) {
  if (kind !== 'music' || duration === null || saysMusic(path)) return kind;
  if (duration < EFFECT_SECONDS) return repeat ? 'ambience' : 'sfx';
  return noise ? 'ambience' : 'music';
}

/**
 * What a track is for: background music, looping ambience, a short sound effect, or a musical sting.
 * The file path is the most reliable signal; the playlist channel is a fallback because
 * packs often put ambience on the music channel.
 */
export function classifyKind({ path = '', name = '', playlistName = '', channel = '', repeat = false, soundboard = false }) {
  const p = String(path).toLowerCase();
  const text = `${p} ${String(name).toLowerCase()} ${String(playlistName).toLowerCase()}`;
  if (/(^|[/_-])(sfx|soundfx|sound-?fx|sound-?effects?|effects?|foley)([/_-]|$)/.test(p) || /soundfxlibrary|door-sounds|creature-sounds/.test(p)) {
    // Packs keep loops (rivers, fires) in their effects folder too; one that repeats on the
    // environment channel is ambience.
    return channel === 'environment' && repeat ? 'ambience' : 'sfx';
  }
  if (/(^|[/_-])stings?([/_-]|$)/.test(p) || /\bsting\b/.test(text)) return 'sting';
  if (/ambi[ae]n|atmos|shortloops|soundscape|audio-ambient/.test(p)) return 'ambience';
  if (saysMusic(p)) return 'music';
  if (soundboard && !repeat) return 'sfx';
  if (channel === 'environment') return repeat ? 'ambience' : 'sfx';
  if (channel === 'interface') return 'sfx';
  return 'music';
}

/**
 * Genre words: what kind of game a track belongs to. Matched as whole words on the track's name,
 * playlist, folders and file path (module folders like "scifi-ambience" count).
 */
const GENRE_WORDS = Object.freeze({
  scifi: [
    'sci-?fi', 'scifi', 'science[\\s_-]?fiction', '(?:deep|outer)[\\s_-]?space', 'spaceship', 'spaceships', 'starship', 'starships', 'spaceport', 'starport',
    'space[\\s_-]?station', 'starfinder', 'cyber\\w*', 'synthwave', 'android', 'androids', 'robot', 'robots', 'robotic', 'droid', 'droids',
    'laser', 'lasers', 'blaster', 'blasters', 'plasma', 'galaxy', 'galactic', 'planet', 'futuristic',
    'hyperspace', 'mech', 'mechs', 'dystopia\\w*', 'orbital', 'asteroid', 'asteroids', 'nebula', 'spacecraft', 'warp[\\s_-]?drive',
  ],
  modern: [
    // Not offices, elevators, gunshots or heists: Pathfinder has those too (and sirens are sea monsters).
    'modern', 'police', 'cop', 'cops', 'car', 'cars', 'traffic', 'highway', 'freeway', 'subway', 'telephone', 'radio',
    'television', 'helicopter', 'airport', 'hospital', 'suburb\\w*', 'mall', 'motel', 'diner',
  ],
  fantasy: [
    'fantasy', 'medieval', 'dragon', 'dragons', 'elf', 'elves', 'elven', 'dwarf', 'dwarves', 'dwarven', 'wizard', 'wizards',
    'sorcer\\w*', 'knight', 'knights', 'goblin', 'goblins', 'orc', 'orcs', 'orcish', 'kingdom', 'mage', 'mages', 'necromancer',
    'paladin', 'druid', 'druids', 'druidic', 'kobold', 'kobolds', 'troll', 'trolls', 'ogre', 'ogres', 'pathfinder', 'golarion', 'faerun',
  ],
});
const GENRE_RES = Object.entries(GENRE_WORDS).map(([genre, words]) => [genre, new RegExp(`(?<![a-z])(?:${words.join('|')})(?![a-z])`, 'g')]);

export const GENRES = Object.freeze(['fantasy', 'modern', 'scifi']);

/** The genre a piece of text points to ('fantasy' | 'modern' | 'scifi'), or null when it says nothing or is torn. */
export function genreOf(...texts) {
  const text = texts
    .map((t) => String(t ?? ''))
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/%20/g, ' ');
  let best = null;
  let bestCount = 0;
  let tie = false;
  for (const [genre, re] of GENRE_RES) {
    const count = text.match(re)?.length ?? 0;
    if (count > bestCount) [best, bestCount, tie] = [genre, count, false];
    else if (count && count === bestCount) tie = true;
  }
  return tie ? null : best;
}

/** Game systems (Foundry system ids) and the genre they're played in. Systems not listed: no guess. */
const SYSTEM_GENRES = Object.freeze({
  fantasy: [
    'pf2e', 'pf1', 'dnd5e', 'dnd4e', 'a5e', 'ose', 'dcc', 'shadowdark', 'wfrp4e', 'archmage', 'dragonbane', 'forbidden-lands',
    'black-flag', 'pf2e-playtest', 'twodsix-fantasy', 'cairn', 'knave', 'mouseguard', 'torgeternity-fantasy', 'theonering', 'tor2e',
    'symbaroum', 'ironsworn', 'od6s-fantasy', 'fbl', 'level-up', 'demonlord', 'shadowofthedemonlord', 'wwn', 'pbta-dungeonworld', 'dungeonworld',
  ],
  modern: ['coc7', 'delta-green', 'deltagreen', 'vtm5e', 'wod5e', 'cof', 'monsterhearts', 'motw', 'city-of-mist', 'kult4e', 'dg', 'bitd-modern', 'vaesen'],
  scifi: [
    'sfrpg', 'sf2e', 'starfinder', 'cyberpunk-red-core', 'cyberpunk', 'alienrpg', 'mothership', 'swnr', 'swn', 'mgt2e', 'twodsix',
    'starwarsffg', 'sw5e', 'lancer', 'shadowrun5e', 'shadowrun6-eden', 'sr6', 'coriolis', 'yzecoriolis', 'blade-runner', 'impmal', 'wh40k-rpg',
  ],
});

/** The genre a game system is played in, or null for a generic or unknown one. */
export function systemGenre(systemId) {
  const id = String(systemId ?? '').toLowerCase();
  for (const [genre, ids] of Object.entries(SYSTEM_GENRES)) if (ids.includes(id)) return genre;
  return null;
}
