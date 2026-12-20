import { ANALYSIS_VERSION, FEATURES, analyzeSamples, audioTags } from './audio-features.js';
import { MODULE_ID } from './constants.js';
import { getLibrary, invalidateLibrary } from './library.js';
import { isActiveGM } from './music.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * Sounder listens to the library: the active GM's browser fetches each playlist file once, decodes
 * it at a low sample rate and measures it (see audio-features.js). Results go to one shared file in
 * the Data folder, so every browser and every world reads them without listening again.
 */

const DIR = 'sounder-data';
const FILE = 'audio-analysis.json';
const RATE = 11025;
/** Enough of a long track to judge it; the rest is only counted for its length. */
const MAX_BYTES = 3_000_000;
const MAX_SECONDS = 150;
/** A file that could not be decoded; not tried again. */
const FAILED = 0;

let data = { version: 1, tracks: {} };
let loaded = false;
const status = { running: false, done: 0, total: 0 };
let stopRequested = false;

/** Pause listening after the current file; Start picks up where it stopped. */
export function stopAnalysis() {
  stopRequested = true;
}

export const analysisStatus = () => ({ ...status });

/** Stored features of a file, or null when it has not been listened to. */
export function analysisFor(path) {
  const row = data.tracks[path];
  return isCurrent(row) ? row : null;
}

/** Measured by this version of the analysis (older results are measured again, not trusted). */
const isCurrent = (row) => Array.isArray(row) && row.length === FEATURES.length && row.at(-1) === ANALYSIS_VERSION;

/** Sounder tried this file and could not decode it. */
export const analysisFailed = (path) => data.tracks[path] === FAILED;

/** A file's musical key (see audio-features.js), or -1. */
export const keyOf = (path) => analysisFor(path)?.[9] ?? -1;

/** A file's length in seconds, when known. */
export const durationOf = (path) => analysisFor(path)?.[0] ?? null;

/** Mood tags a music file earns by how it sounds. */
export function audioTagsFor(path, nameTags = []) {
  const row = analysisFor(path);
  return row ? audioTags(row, nameTags) : [];
}

/** Measured by an older version of the analysis, or never: listen (again). */
const needsListening = (path) => {
  const row = data.tracks[path];
  return row !== FAILED && !isCurrent(row);
};

function changed() {
  invalidateLibrary();
  Hooks.callAll(`${MODULE_ID}.libraryChanged`);
}

export async function loadAnalysis() {
  data = { version: 1, tracks: await readSaved() };
  loaded = true;
  changed();
}

/** The results already on disk (another GM's browser may have saved some). */
async function readSaved() {
  try {
    const response = await fetch(`${DIR}/${FILE}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return {};
    const json = await response.json();
    return json && typeof json.tracks === 'object' ? json.tracks : {};
  } catch {
    return {};
  }
}

async function save() {
  // Keep what others saved meanwhile; this browser's newer results win.
  data.tracks = { ...(await readSaved()), ...data.tracks };
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  await FilePicker.createDirectory('data', DIR).catch(() => null);
  const file = new File([JSON.stringify(data)], FILE, { type: 'application/json' });
  await FilePicker.upload('data', DIR, file, {}, { notify: false });
}

let worker = null;
let nextJob = 0;
const jobs = new Map();

/** Measure in a worker when the browser allows one; otherwise here. */
function measure(samples, rate, duration) {
  if (!worker && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./audio-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const job = jobs.get(data.id);
        jobs.delete(data.id);
        if (data.error) job?.reject(new Error(data.error));
        else job?.resolve(data.row);
      };
    } catch {
      worker = false;
    }
  }
  if (!worker) return Promise.resolve(analyzeSamples(samples, rate, { duration }));
  const id = ++nextJob;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, samples, rate, duration }, [samples.buffer]);
  });
}

/** Fetch the start of a file (all of a short one) and measure it. */
export async function analyzeFile(path) {
  // A cut can land mid-frame and fail to decode: try a shorter start, then the whole file.
  let lastError = null;
  for (const max of [MAX_BYTES, MAX_BYTES / 3, 0]) {
    try {
      return await analyzeStart(path, max);
    } catch (err) {
      lastError = err;
      if (String(err).startsWith('Error: HTTP')) break;
    }
  }
  throw lastError;
}

async function analyzeStart(path, maxBytes) {
  const response = await fetch(path, maxBytes ? { headers: { Range: `bytes=0-${maxBytes - 1}` } } : {});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const total = Number(response.headers.get('Content-Range')?.split('/')[1]) || null;
  const buffer = await response.arrayBuffer();
  const bytes = buffer.byteLength;
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer);
  const length = Math.min(audio.length, MAX_SECONDS * RATE);
  const mono = new Float32Array(length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c);
    for (let i = 0; i < length; i++) mono[i] += channel[i] / audio.numberOfChannels;
  }
  // Only the start was fetched: estimate the whole length from the file size.
  const partial = response.status === 206 && total && total > bytes;
  const duration = partial ? (audio.duration * total) / bytes : audio.duration;
  return measure(mono, RATE, duration);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Listen to every local playlist file not analyzed yet: music first (its mood tags matter most),
 * then ambience, then effects. One file at a time with a pause, so play doesn't stutter.
 * @param {{force?: boolean}} [options] force: listen to everything again
 */
export async function analyzeLibrary({ force = false } = {}) {
  if (status.running || !game.user.isGM) return;
  if (!loaded) await loadAnalysis();
  const order = { music: 0, sting: 1, ambience: 2, sfx: 3 };
  const queue = [...new Map(getLibrary().filter((i) => i.path && i.source !== 'syrinscape').map((i) => [i.path, i])).values()]
    .filter((i) => force || needsListening(i.path))
    .sort((a, b) => (order[a.kind] ?? 4) - (order[b.kind] ?? 4))
    .map((i) => i.path);
  if (!queue.length) return;
  stopRequested = false;
  Object.assign(status, { running: true, done: 0, total: queue.length });
  Hooks.callAll(`${MODULE_ID}.analysisProgress`, analysisStatus());
  console.log(`${MODULE_ID} | listening to ${queue.length} tracks in the background`);
  let unsaved = 0;
  try {
    for (const path of queue) {
      if (stopRequested || (!getSetting(SETTINGS.audioAnalysis) && !force)) break;
      try {
        data.tracks[path] = await analyzeFile(path);
      } catch (err) {
        data.tracks[path] = FAILED;
        console.debug(`${MODULE_ID} | could not analyze ${path}`, err);
      }
      status.done += 1;
      unsaved += 1;
      if (unsaved >= 25) {
        unsaved = 0;
        await save().catch((err) => console.warn(`${MODULE_ID} | saving audio analysis failed`, err));
        changed();
      }
      if (status.done % 5 === 0) Hooks.callAll(`${MODULE_ID}.analysisProgress`, analysisStatus());
      await sleep(document.hidden ? 100 : 350);
    }
  } finally {
    status.running = false;
    if (unsaved) await save().catch((err) => console.warn(`${MODULE_ID} | saving audio analysis failed`, err));
    changed();
    Hooks.callAll(`${MODULE_ID}.analysisProgress`, analysisStatus());
  }
}

/** On load: read the shared results; the active GM then listens to anything new. */
export async function startAudioAnalysis() {
  await loadAnalysis();
  if (isActiveGM() && getSetting(SETTINGS.audioAnalysis)) {
    // Let the world finish loading first.
    setTimeout(() => analyzeLibrary().catch((err) => console.error(`${MODULE_ID} | audio analysis`, err)), 15000);
  }
}
