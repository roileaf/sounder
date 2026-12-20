import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting, setSetting } from './settings.js';
import { classifyKind, tagTrack } from './tagger.js';

/**
 * Sound files that sit in folders rather than playlists: the folders of sound modules that play
 * files directly (Soundbrett, PF2e Creature Sounds, SoundFx Library, Moulinette's downloads) and any
 * folder the GM names. They join the library as effects and loops; a music file gets a world
 * playlist entry the first time it plays as music.
 */

const PREFIX = 'file:';
const AUDIO = /\.(mp3|ogg|oga|opus|wav|webm|m4a|flac|aac)$/i;

let items = [];

const DESCRIBED = /^(.+?)\s+Monster\s+(Attack|Death|Pain|Hurt|Idle|Voice|Call|Growl|Roar)\s+\d+\b/i;
// SamiOli Studios names folders and files "sami<creature>" or "ben<creature>-attack-1".
const SAMIOLI = /^(sami|ben)(?=[a-z]{3,})/i;
const GENERIC = /^(attacks?|hurt|death|die|dying|pain|idle|voice|vocals?|growls?|bites?|roars?|calls?|single|loops?|misc|other)$/i;

export const isFolderUuid = (uuid) => typeof uuid === 'string' && uuid.startsWith(PREFIX);
export const isAudioPath = (value) => typeof value === 'string' && AUDIO.test(value);

/** Folders of the sound modules Sounder knows, when they're installed. */
export function knownSoundFolders() {
  const out = [];
  const has = (id) => !!game.modules.get(id);
  if (game.modules.get('soundbrett')?.active) {
    let dir = 'sounds';
    try {
      dir = game.settings.get('soundbrett', 'soundDirectory') || dir;
    } catch {
      /* not registered */
    }
    out.push({ path: dir, source: 'Soundbrett' });
  }
  if (has('pf2e-creature-sounds')) out.push({ path: 'modules/pf2e-creature-sounds/sounds', source: 'PF2e Creature Sounds' });
  if (has('soundfxlibrary')) out.push({ path: 'modules/soundfxlibrary', source: 'SoundFx Library' });
  if (has('moulinette-soundboards') || has('moulinette')) out.push({ path: 'moulinette/sounds', source: 'Moulinette' });
  return out;
}

/** The folders to index: the known modules' (if on) and the GM's own list. */
export function soundFolders() {
  const own = String(getSetting(SETTINGS.soundFolders) ?? '')
    .split(/[;\n,]/)
    .map((s) => s.trim().replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .map((path) => ({ path, source: path.split('/').at(-1) }));
  const known = getSetting(SETTINGS.soundModules) ? knownSoundFolders() : [];
  const seen = new Set();
  return [...known, ...own].filter((f) => !seen.has(f.path) && seen.add(f.path));
}

async function browseAll(root) {
  const FP = foundry.applications.apps.FilePicker.implementation;
  const files = [];
  const queue = [root];
  let guard = 0;
  while (queue.length && guard++ < 2000) {
    const dir = queue.shift();
    try {
      const result = await FP.browse('data', dir);
      for (const f of result.files ?? []) if (AUDIO.test(f)) files.push(f);
      queue.push(...(result.dirs ?? []));
    } catch {
      /* a folder that doesn't exist or can't be read */
    }
  }
  return files;
}

const signature = (folders) => folders.map((f) => `${f.path}@${game.modules.get(f.path.split('/')[1])?.version ?? ''}`).join('|');

const humanize = (s) =>
  decodeURIComponent(s)
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Soundbrett's own names and tags for its files. */
function soundbrettConfig() {
  try {
    return game.modules.get('soundbrett')?.active ? (game.settings.get('soundbrett', 'soundSettings') ?? {}) : {};
  } catch {
    return {};
  }
}

const soundbrettId = (path) => {
  try {
    return btoa(encodeURIComponent(path)).replace(/=/g, '');
  } catch {
    return null;
  }
};

/** Library items for a list of files (pure, for tests). */
export function folderItems(files, { folderOf = () => null, config = {} } = {}) {
  return files.map((path) => {
    const folder = folderOf(path);
    const rel = folder ? path.slice(folder.path.length).replace(/^\/+/, '') : path;
    const parts = rel.split('/');
    const sami = /samioli/i.test(path);
    let file = humanize(parts.at(-1));
    if (sami) file = file.replace(SAMIOLI, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    // SamiOli Studios names its folders "sami<creature>".
    // "Kobold B": a second set of the same creature.
    const dirs = parts.slice(0, -1).map((d) => {
      const h = humanize(d).replace(/\s[A-Z]$/, '');
      return sami ? h.replace(SAMIOLI, '') : h;
    });
    const own = config[soundbrettId(path)] ?? null;
    // Numbered takes ("arrow-fly-by-2", "Rat_11") read better under their folder's name.
    const coded = !sami && /^[\w-]*\d+$/.test(file.replace(/\s/g, '')) && dirs.length;
    // A folder named for what the creature does ("Rat/Attack") keeps the creature in front.
    const label = GENERIC.test(dirs.at(-1) ?? '') && dirs.length > 1 ? `${dirs.at(-2)} ${dirs.at(-1)}` : dirs.at(-1);
    // Libraries that list what a take sounds like after its name ("Treant Monster Pain 2 Tree
    // Creature Croak Groan") keep only the creature and what it does; the rest still searches.
    const described = file.match(DESCRIBED);
    const name = own?.name || (described ? `${described[1]} ${described[2]}`.trim() : null) || (coded ? `${label} ${file.match(/(\d+)\s*$/)?.[1] ?? ''}`.trim() : file);
    const repeat = !!own?.loop || /(^|\/)loops?(\/|$)/i.test(rel) || /\bloop\b/i.test(file);
    const playlistName = [folder?.source, dirs[0]].filter(Boolean).join(' · ');
    const kind = classifyKind({ path, name, playlistName, channel: 'environment', repeat });
    const tags = [...new Set([...tagTrack({ own: [name, file, ...(own?.tags ?? [])], folders: dirs }), ...(own?.tags ?? [])])];
    return {
      uuid: `${PREFIX}${path}`,
      id: path,
      name,
      playlistName,
      playlistId: null,
      path,
      kind,
      tags,
      repeat,
      volume: own?.volume ?? 0.8,
      source: 'folder',
      search: `${name} ${file} ${playlistName} ${dirs.join(' ')} ${tags.join(' ')} ${kind}`.toLowerCase(),
    };
  });
}

/** Index the sound folders (GM only), reusing this browser's last scan while nothing changed. */
export async function loadFolderSounds({ rescan = false } = {}) {
  items = [];
  if (!game.user.isGM) return items;
  const folders = soundFolders();
  if (!folders.length) return items;
  const sig = signature(folders);
  let cached = getSetting(SETTINGS.folderIndex) ?? {};
  if (rescan || cached.sig !== sig || !Array.isArray(cached.files)) {
    const files = [];
    for (const f of folders) files.push(...(await browseAll(f.path)));
    cached = { sig, files: [...new Set(files)] };
    await setSetting(SETTINGS.folderIndex, cached).catch((err) => console.warn(`${MODULE_ID} | folder index`, err));
  }
  const folderOf = (path) => folders.find((f) => path.startsWith(`${f.path}/`)) ?? null;
  items = folderItems(cached.files, { folderOf, config: soundbrettConfig() });
  return items;
}

export const folderSoundItems = () => items;
