import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';
import { tagTrack } from './tagger.js';

/**
 * dScryb through its official Foundry module. The module loads dScryb's catalogue (no sign-in
 * needed to read it; what the account owns is marked) and its files are plain URLs every client
 * can play. So the tracks the GM owns join Sounder's library like any file: music, ambience and
 * effects that the director, soundscapes and creature sounds can use. A spot effect can also name
 * a dScryb effect directly: "dscryb:Sword Clash".
 */

const PREFIX = 'dscryb:';

export const isDscrybSrc = (src) => typeof src === 'string' && src.toLowerCase().startsWith(PREFIX);
export const dscrybName = (src) => src.slice(PREFIX.length).trim();

function api() {
  if (!getSetting(SETTINGS.dscrybSounds) || !game.modules.get('dscryb')?.active) return null;
  return game.dscryb?.api?.playSfxByName ? game.dscryb.api : null;
}

export const dscrybAvailable = () => !!api();

/** Play a dScryb effect by name: for everyone, or (preview) only here. */
export async function playDscryb(src, { volume, broadcast = true } = {}) {
  const dscryb = api();
  if (!dscryb) {
    if (!broadcast) ui.notifications.warn('SOUNDER.Dscryb.Unavailable', { localize: true });
    return null;
  }
  try {
    return await dscryb.playSfxByName(dscrybName(src), { broadcast, ...(volume != null ? { volume } : {}) });
  } catch (err) {
    console.warn(`${MODULE_ID} | dScryb effect failed`, err);
    return null;
  }
}

/* -------------------------------------------- */
/*  The dScryb library                          */
/* -------------------------------------------- */

let items = [];
const DSCRYB_PLAYLIST = 'Dscryb Sounds';
const KINDS = { ambiences: 'ambience', ambience: 'ambience', music: 'music', 'sound effects': 'sfx', sfx: 'sfx' };
const audioUrl = (filename) => `https://corsnomore.azurewebsites.net/audio/${filename}.ogg`;

const tidy = (value) => {
  let text = String(value ?? '');
  try {
    text = decodeURIComponent(text);
  } catch {
    /* already plain */
  }
  return text
    .replace(/&#8217;|&#039;|&rsquo;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
};

/** dScryb's catalogue ({categories: [{label, tracks}]}) as library items: only what the account may play. */
export function dscrybItems(library) {
  const out = [];
  for (const category of library?.categories ?? []) {
    const kind = KINDS[String(category.label ?? '').toLowerCase()];
    if (!kind) continue;
    for (const t of category.tracks ?? []) {
      const name = tidy(t.name);
      if (!t.audio_filename || !name || t.owned === false) continue;
      const path = t.playableUrl || audioUrl(t.audio_filename);
      const setting = t.genre?.[0]?.name ?? t.genre?.[0]?.key ?? '';
      const own = (t.tag ?? []).map((g) => String(g?.name ?? '').trim()).filter(Boolean);
      const tags = [...tagTrack({ own: [name, ...own] })];
      out.push({
        uuid: `file:${path}`,
        id: String(t.id ?? t.audio_filename),
        name,
        playlistName: ['dScryb', setting].filter(Boolean).join(' · '),
        playlistId: null,
        path,
        kind,
        tags,
        repeat: kind !== 'sfx',
        volume: kind === 'music' ? 0.5 : kind === 'ambience' ? 0.5 : 0.8,
        duration: Number(t.audio_duration) || null,
        source: 'dscryb',
        search: `${name} dscryb ${setting} ${own.join(' ')} ${tags.join(' ')} ${kind}`.toLowerCase(),
      });
    }
  }
  return out;
}

/** Read the dScryb module's catalogue (GM only), and again whenever the module refreshes it. */
export async function loadDscryb(onChange = () => {}) {
  items = [];
  if (!game.user.isGM || !getSetting(SETTINGS.dscrybSounds) || !game.modules.get('dscryb')?.active) return items;
  const api = game.dscryb?.api;
  if (!api?.getAllAvailableAudio) return items;
  Hooks.on('dscrybAudioLibraryUpdated', (library) => {
    items = dscrybItems(library);
    onChange();
  });
  // Both modules switching the music when a fight starts would play two tracks at once.
  let theirCombat = false;
  try {
    theirCombat = !!game.settings.get('dscryb', 'combatMusic');
  } catch {
    /* an older dScryb */
  }
  if (theirCombat && getSetting(SETTINGS.combatAutomation)) ui.notifications.info('SOUNDER.Dscryb.CombatClash', { localize: true });
  try {
    items = dscrybItems(await api.getAllAvailableAudio());
  } catch (err) {
    console.warn(`${MODULE_ID} | dScryb library unavailable`, err);
  }
  return items;
}

export const dscrybLibraryItems = () => items;

/** Stop the music dScryb plays for the table, so Sounder's music doesn't play over it. */
export async function stopDscrybMusic() {
  const playlist = game.playlists.getName(DSCRYB_PLAYLIST);
  const music = playlist?.sounds.find((s) => s.name === 'Music' && s.playing);
  if (music) await playlist.stopSound(music);
}
