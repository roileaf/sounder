import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting, setSetting } from './settings.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';

/**
 * "Why did this play?" Whatever starts music in Sounder leaves a note of what it was. One note is
 * kept for the world, about the track (or playlist) playing now, so every GM sees the same answer.
 * Music without a note was started by Foundry itself: its playlist, or the scene's.
 */

/** Every reason, with its icon. The text is SOUNDER.Why.<reason>. */
export const REASONS = Object.freeze({
  // A GM did it.
  picked: 'fa-hand-pointer',
  suggestion: 'fa-hand-pointer',
  journal: 'fa-book-open',
  // The director did it.
  autopilot: 'fa-wand-magic-sparkles',
  follow: 'fa-wand-magic-sparkles',
  biome: 'fa-wand-magic-sparkles',
  tension: 'fa-gauge-high',
  fight: 'fa-khanda',
  fightTurn: 'fa-khanda',
  // Something the GM set up did it.
  combatPlaylist: 'fa-khanda',
  combatScape: 'fa-khanda',
  afterFight: 'fa-rotate-left',
  soundscape: 'fa-layer-group',
  sceneScape: 'fa-map',
  area: 'fa-draw-polygon',
  scenePlaylist: 'fa-map',
  playlist: 'fa-list',
});

const save = (note) => setSetting(SETTINGS.playReason, note).catch((err) => console.warn(`${MODULE_ID} | could not note why music plays`, err));

/**
 * Note what starts the music.
 * @param {{uuid?: string, playlist?: string}} target the track, or the id of the playlist
 * @param {{by: string, tags?: string[], name?: string}} why
 */
export function noteReason(target, why) {
  if (!getSetting(SETTINGS.whyPlaying) || !why?.by) return;
  save({ ...target, by: why.by, tags: why.tags ?? [], name: why.name ?? '', user: game.user.id });
}

/** The noted music stopped: starting it again some other way must not show the old reason. */
export function forgetReason({ uuid = null, playlist = null }) {
  if (!game.user.isGM) return;
  const note = getSetting(SETTINGS.playReason);
  if ((uuid && note?.uuid === uuid) || (playlist && note?.playlist === playlist)) save({});
}

/**
 * Which reason a playing track has: the note when it is about this track, else Foundry's playlist.
 * @returns {{by: string, tags: string[], name: string, user?: string}|null}
 */
export function pickReason(note, { uuid, playlistId = null, playlistName = '', scenePlaylistId = null }) {
  if (note?.by in REASONS && (note.uuid === uuid || (note.playlist && note.playlist === playlistId))) return { tags: [], name: '', ...note };
  // Syrinscape without a note was started from the Syrinscape app, which Sounder can't ask.
  if (isSyrinscapeUuid(uuid)) return null;
  return { by: scenePlaylistId && scenePlaylistId === playlistId ? 'scenePlaylist' : 'playlist', tags: [], name: playlistName };
}

/** The reason for a playing track in words, ready to show, or null when there's nothing to say. */
export function reasonFor({ uuid, playlist = null }) {
  if (!getSetting(SETTINGS.whyPlaying) || !uuid) return null;
  const scene = game.scenes.active ?? canvas?.scene;
  const reason = pickReason(getSetting(SETTINGS.playReason), {
    uuid,
    playlistId: playlist?.id ?? null,
    playlistName: playlist?.name ?? '',
    scenePlaylistId: scene?.playlist?.id ?? null,
  });
  if (!reason) return null;
  const user = reason.user === game.user.id ? game.i18n.localize('SOUNDER.Why.You') : (game.users.get(reason.user)?.name ?? game.i18n.localize('SOUNDER.Why.AGM'));
  let text = game.i18n.format(`SOUNDER.Why.${reason.by}`, { user, name: reason.name });
  if (reason.tags.length) {
    const tags = reason.tags.map((t) => game.i18n.localize(`SOUNDER.Tag.${t}`)).join(', ');
    text += ` · ${game.i18n.format('SOUNDER.Director.Fits', { tags })}`;
  }
  return { icon: REASONS[reason.by], text };
}
