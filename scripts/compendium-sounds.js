import { MODULE_ID } from './constants.js';
import { fileTitle, folderSoundItems } from './folder-sounds.js';
import { trpgTitleFor } from './trpg-music.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * Playlists that live in compendiums (Michael Ghelfi Studios, Baileywiki and most content modules
 * ship their music this way). Sounder lists their tracks next to the world's own without importing
 * anything; a track is imported (its whole playlist, once) only when it has to play as music.
 */

const PREFIX = 'Compendium.';
/** The track fields Sounder reads from a compendium's index (Foundry indexes only name and sort by default). */
const SOUND_FIELDS = ['name', 'path', 'description', 'repeat', 'volume', 'channel'];
/** Every compendium track: raw index rows, read once per session (packs don't change while running). */
let rows = null;
let loading = null;

export const isCompendiumUuid = (uuid) => typeof uuid === 'string' && uuid.startsWith(PREFIX);

/** Read every playlist compendium's index (names, files, modes), without loading documents. */
export function loadCompendiumSounds() {
  if (!getSetting(SETTINGS.compendiumPlaylists)) {
    rows = [];
    return Promise.resolve(rows);
  }
  loading ??= (async () => {
    const out = [];
    for (const pack of game.packs) {
      if (pack.documentName !== 'Playlist') continue;
      let index;
      try {
        // Asked for whole, an index's embedded sounds carry only name and sort: each field has to be named.
        index = await pack.getIndex({ fields: ['name', 'mode', 'channel', 'description', ...SOUND_FIELDS.map((f) => `sounds.${f}`)] });
      } catch (err) {
        console.warn(`${MODULE_ID} | could not read ${pack.collection}`, err);
        continue;
      }
      const source = pack.metadata.packageType === 'module' ? (game.modules.get(pack.metadata.packageName)?.title ?? '') : '';
      for (const entry of index) {
        for (const sound of entry.sounds ?? []) {
          if (!sound?.path) continue;
          out.push({
            uuid: `${PREFIX}${pack.collection}.Playlist.${entry._id}.PlaylistSound.${sound._id}`,
            id: sound._id,
            name: sound.name,
            path: sound.path,
            description: sound.description ?? '',
            repeat: !!sound.repeat,
            volume: sound.volume ?? 0.5,
            channel: sound.channel || entry.channel || 'music',
            playlistId: entry._id,
            playlistName: entry.name,
            soundboard: entry.mode === CONST.PLAYLIST_MODES.DISABLED,
            pack: pack.collection,
            packTitle: pack.title,
            source,
          });
        }
      }
    }
    rows = out;
    return rows;
  })();
  return loading;
}

/** The compendium tracks read so far (empty until loadCompendiumSounds has run). */
export const compendiumRows = () => rows ?? [];

export function resetCompendiumSounds() {
  rows = null;
  loading = null;
}

/** The world copy of a track, if its playlist was imported already (matched by file). */
function worldCopy(path) {
  for (const playlist of game.playlists) {
    const sound = playlist.sounds.find((s) => s.path === path);
    if (sound) return sound;
  }
  return null;
}

/** A playlist track by uuid, world or compendium: the compendium one only if imported. */
export function trackFor(uuid) {
  if (!uuid) return null;
  if (uuid.startsWith(FILE_PREFIX)) return worldCopy(uuid.slice(FILE_PREFIX.length));
  if (!isCompendiumUuid(uuid)) return fromUuidSync(uuid);
  const row = compendiumRows().find((r) => r.uuid === uuid);
  return row ? worldCopy(row.path) : null;
}

const FOLDER_NAME = 'Sounder · imported sounds';
const FILE_PREFIX = 'file:';
const FILES_PLAYLIST = 'Sounder · music from other sources';

/** A music file from a sound folder gets an entry in one Sounder playlist, so it streams to everyone. */
async function fileTrack(path) {
  const copy = worldCopy(path);
  if (copy) return copy;
  const folder = await importFolder();
  let playlist = game.playlists.find((p) => p.getFlag(MODULE_ID, 'folderMusic'));
  playlist ??= await CONFIG.Playlist.documentClass.create({
    name: FILES_PLAYLIST,
    folder: folder.id,
    mode: CONST.PLAYLIST_MODES.DISABLED,
    flags: { [MODULE_ID]: { folderMusic: true } },
  });
  // The name the library shows for the file (its pack's title, or a readable file name).
  const name = trpgTitleFor(path) ?? folderSoundItems().find((i) => i.path === path)?.name ?? fileTitle(path.split('/').at(-1));
  const [sound] = await playlist.createEmbeddedDocuments('PlaylistSound', [{ name, path, channel: 'music' }]);
  return sound ?? null;
}

async function importFolder() {
  const existing = game.folders.find((f) => f.type === 'Playlist' && f.getFlag(MODULE_ID, 'compendiumImports'));
  if (existing) return existing;
  return CONFIG.Folder.documentClass.create({ name: FOLDER_NAME, type: 'Playlist', color: '#2f8f72', flags: { [MODULE_ID]: { compendiumImports: true } } });
}

/**
 * The world track to play for a uuid. A compendium track's playlist is imported into the world
 * once (into a "Sounder · from compendiums" folder), so Foundry can stream it to every player.
 */
export async function ensureWorldTrack(uuid) {
  if (uuid?.startsWith(FILE_PREFIX)) return fileTrack(uuid.slice(FILE_PREFIX.length));
  if (!isCompendiumUuid(uuid)) return fromUuidSync(uuid);
  const row = compendiumRows().find((r) => r.uuid === uuid);
  if (!row) return null;
  const copy = worldCopy(row.path);
  if (copy) return copy;
  const pack = game.packs.get(row.pack);
  if (!pack) return null;
  const folder = await importFolder();
  const source = await pack.getDocument(row.playlistId);
  if (!source) return null;
  // Not importFromCompendium(): that one also opens the Playlists tab in the sidebar.
  const data = { ...game.playlists.fromCompendium(source), folder: folder.id };
  const playlist = await CONFIG.Playlist.documentClass.create(data, { fromCompendium: true });
  return playlist?.sounds.find((s) => s.path === row.path) ?? null;
}
