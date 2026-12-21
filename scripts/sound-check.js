import { serverAnswers } from './audio-analysis.js';
import { isDscrybSrc } from './dscryb.js';
import { isMgsUuid } from './mgs.js';
import { isWildcard } from './scheduler.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';

/**
 * The broken sound finder: which files that playlists and soundscapes use are gone. Foundry only
 * tells the browser console, so a moved folder otherwise shows up as silence in the middle of a game.
 */

/** Requests at a time: quick on a local server, gentle on a hosted one. */
const AT_ONCE = 8;

/** Sounds that stream from elsewhere have no file here to look for. */
const streams = (src) => isSyrinscapeUuid(src) || isMgsUuid(src) || isDscrybSrc(src);

/**
 * Every file in use and what uses it, plus the playlists and tracks soundscapes point at.
 * @returns {{files: Map<string, object[]>, links: Array<{uuid?: string, playlistId?: string, use: object}>}}
 */
export function gatherSounds(playlists, soundscapes) {
  const files = new Map();
  const links = [];
  const add = (path, use) => {
    if (!path || streams(path)) return;
    if (!files.has(path)) files.set(path, []);
    files.get(path).push(use);
  };
  for (const playlist of playlists) {
    for (const track of playlist.sounds) add(track.path, { kind: 'playlist', id: playlist.id, name: playlist.name, sound: track.name });
  }
  for (const scape of soundscapes) {
    const use = (sound) => ({ kind: 'scape', id: scape.id, name: scape.name, sound });
    for (const layer of scape.layers) add(layer.src, use(layer.name));
    for (const shot of scape.oneShots) for (const src of shot.srcs) add(src, use(shot.name));
    const { trackUuid, playlistId } = scape.music;
    if (trackUuid?.startsWith('file:')) add(trackUuid.slice(5), use(''));
    else if (trackUuid && !streams(trackUuid)) links.push({ uuid: trackUuid, use: use('') });
    else if (!trackUuid && playlistId) links.push({ playlistId, use: use('') });
  }
  return { files, links };
}

/** Thrown when the server went away: nothing can be said about any file then. */
export class ServerGone extends Error {}

/** @returns {Promise<'ok'|'missing'|'unknown'>} unknown: it could not be told (another site's file) */
async function fileState(path) {
  if (isWildcard(path)) {
    try {
      const found = await foundry.applications.apps.FilePicker.implementation.browse('data', path, { wildcard: true });
      return found?.files?.length ? 'ok' : 'missing';
    } catch {
      if (!(await serverAnswers())) throw new ServerGone();
      return 'missing';
    }
  }
  try {
    const response = await fetch(path, { method: 'HEAD', cache: 'no-store' });
    if (response.status === 404 || response.status === 410) return 'missing';
    if (!response.ok) return 'unknown';
    // Some hosts answer a missing file with a web page.
    return /^text\/html/i.test(response.headers.get('content-type') ?? '') ? 'missing' : 'ok';
  } catch {
    if (!(await serverAnswers())) throw new ServerGone();
    return 'unknown';
  }
}

const linkGone = async ({ uuid, playlistId }) => (uuid ? !(await fromUuid(uuid).catch(() => null)) : !game.playlists.get(playlistId));

/**
 * Look for every file. Changes nothing.
 * @param {{playlists: Iterable, soundscapes: object[], onProgress?: Function, keepGoing?: () => boolean}} options
 * @returns {Promise<{checked: number, unknown: number, broken: Array<{path: string|null, uses: object[]}>}|null>}
 *   null when stopped; throws ServerGone when the server stops answering
 */
export async function checkSounds({ playlists, soundscapes, onProgress = () => {}, keepGoing = () => true }) {
  const { files, links } = gatherSounds(playlists, soundscapes);
  const queue = [...files.keys()];
  const total = queue.length;
  const broken = [];
  let done = 0;
  let unknown = 0;
  let gone = false;
  const work = async () => {
    while (queue.length && keepGoing() && !gone) {
      const path = queue.shift();
      const state = await fileState(path).catch((err) => {
        gone = true;
        throw err;
      });
      if (state === 'missing') broken.push({ path, uses: files.get(path) });
      else if (state === 'unknown') unknown += 1;
      onProgress({ done: ++done, total });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (!keepGoing()) return null;
  for (const link of links) if (await linkGone(link)) broken.push({ path: null, uses: [link.use] });
  broken.sort((a, b) => a.uses[0].name.localeCompare(b.uses[0].name) || String(a.path).localeCompare(String(b.path)));
  return { checked: total + links.length, unknown, broken };
}

/** A path as people read it. */
export function readablePath(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
