import { MODULE_ID } from './constants.js';
import { getItem } from './library.js';
import { playPlaylist } from './music.js';
import { noteReason } from './play-reason.js';
import * as service from './service.js';
import { SETTINGS, getActiveState, getSetting, getSoundscapes } from './settings.js';

/**
 * Journal links: write @Sounder[Murky Swamp] (or @Sounder[Murky Swamp]{Into the bog}) in any
 * journal page and it becomes a play button. Prep the audio with the adventure text, and never
 * search the library mid-session.
 *
 * What a link can name:
 *   a soundscape (name or id)    plays it, or stops it if it is already on
 *   stop                         fades out everything
 *   a track or playlist uuid     plays it
 *   a library item uuid          music plays, ambience toggles a layer, effects fire,
 *                                Syrinscape moods start (e.g. syrinscape:m:123)
 */
const PATTERN = /@Sounder\[([^\]]+)\](?:\{([^}]+)\})?/gi;

export function registerJournalLinks() {
  if (!getSetting(SETTINGS.journalLinks)) return;
  CONFIG.TextEditor.enrichers.push({ pattern: PATTERN, enricher: enrichLink });
  document.addEventListener('click', onLinkClick);
  acceptSoundscapeDrops();
}

/** Drag data for a soundscape card; journal editors turn it into a link when dropped. */
export const SCAPE_DRAG_TYPE = 'SounderSoundscape';

/**
 * The link text for a soundscape. It names the id, so renaming the soundscape keeps the link
 * working; the label shows the name.
 */
export const soundscapeLink = (scape, label = scape.name) => `@Sounder[${scape.id}]{${String(label).replace(/[{}]/g, '')}}`;

/**
 * Journal editors (ProseMirror and the code editor) ask TextEditor.getContentLink what to write for
 * whatever is dropped on them. Answer for soundscapes and pass everything else on. Patched on the
 * base class, so systems that subclass TextEditor and call super still get it.
 */
function acceptSoundscapeDrops() {
  const TextEditor = foundry.applications.ux.TextEditor;
  const original = TextEditor.getContentLink;
  TextEditor.getContentLink = async function (data, options = {}) {
    if (data?.type !== SCAPE_DRAG_TYPE) return original.call(this, data, options);
    const scape = getSoundscapes().find((s) => s.id === data.id);
    return scape ? soundscapeLink(scape, options.label || scape.name) : null;
  };
}

/** @returns {{kind: string, id?: string, uuid?: string, name: string, icon: string}|null} */
export function resolveTarget(text) {
  const target = text.trim();
  if (target.toLowerCase() === 'stop') {
    return { kind: 'stop', name: game.i18n.localize('SOUNDER.StopEverythingShort'), icon: 'fa-solid fa-volume-xmark' };
  }
  const scapes = getSoundscapes();
  const scape = scapes.find((s) => s.id === target) ?? scapes.find((s) => s.name.toLowerCase() === target.toLowerCase());
  if (scape) return { kind: 'scape', id: scape.id, name: scape.name, icon: scape.icon || 'fa-solid fa-wind' };
  const item = getItem(target);
  if (item) {
    const icons = { music: 'fa-solid fa-music', ambience: 'fa-solid fa-wind', mood: 'fa-solid fa-dragon', sfx: 'fa-solid fa-bolt', sting: 'fa-solid fa-bolt' };
    return { kind: item.kind, uuid: item.uuid, name: item.name, icon: icons[item.kind] ?? 'fa-solid fa-music' };
  }
  const doc = fromUuidSync(target);
  if (doc?.documentName === 'Playlist') return { kind: 'playlist', uuid: doc.uuid, name: doc.name, icon: 'fa-solid fa-list-music' };
  if (doc?.documentName === 'PlaylistSound') return { kind: 'music', uuid: doc.uuid, name: doc.name, icon: 'fa-solid fa-music' };
  return null;
}

function enrichLink(match) {
  const [, target, label] = match;
  const resolved = resolveTarget(target);
  const link = document.createElement('a');
  link.classList.add('sounder-link');
  link.dataset.sounderTarget = target.trim();
  if (!resolved) {
    link.classList.add('broken');
    link.dataset.tooltip = game.i18n.format('SOUNDER.Link.Missing', { target: target.trim() });
    link.innerHTML = `<i class="fa-solid fa-link-slash"></i> `;
    link.append(label ?? target);
    return link;
  }
  link.dataset.tooltip = game.i18n.format(game.user.isGM ? 'SOUNDER.Link.Play' : 'SOUNDER.Link.GMOnly', { name: resolved.name });
  link.innerHTML = `<i class="${resolved.icon}"></i> `;
  link.append(label ?? resolved.name);
  return link;
}

async function onLinkClick(event) {
  const link = event.target.closest?.('a.sounder-link');
  if (!link) return;
  event.preventDefault();
  event.stopPropagation();
  if (!game.user.isGM) return;
  const target = resolveTarget(link.dataset.sounderTarget ?? '');
  if (!target) {
    ui.notifications.warn(game.i18n.format('SOUNDER.Link.Missing', { target: link.dataset.sounderTarget }));
    return;
  }
  try {
    await playTarget(target);
  } catch (err) {
    console.error(`${MODULE_ID} | journal link`, err);
  }
}

async function playTarget(target) {
  switch (target.kind) {
    case 'stop':
      return service.stopEverything();
    case 'scape':
      return getActiveState().id === target.id ? service.stopSoundscape({ withMusic: true }) : service.activateSoundscape(target.id, { by: 'journal' });
    case 'playlist':
      noteReason({ playlist: fromUuidSync(target.uuid)?.id }, { by: 'journal' });
      return playPlaylist(fromUuidSync(target.uuid), { exclusive: true });
    case 'ambience':
      return service.toggleLayer(target.uuid);
    case 'mood':
      return service.toggleMood(target.uuid);
    case 'sfx':
    case 'sting':
      return service.fireEffect(target.uuid);
    default:
      return service.playMusic(target.uuid, { why: { by: 'journal' } });
  }
}
