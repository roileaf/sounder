import { ANALYSIS_VERSION, FEATURES, analyzeSamples, audioTags, combinePieces, detectScale, features, levelGain, similarity, soundsLikeMusic, soundsLikeNoise } from './audio-features.js';
import { MODULE_ID } from './constants.js';
import { KEY_BYTES, contentKey } from './content-key.js';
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
/**
 * A file that could not be decoded; not tried again. Up to 0.1.23 this was 0, and a lost connection
 * was marked the same way: those are tried once more.
 */
const FAILED = -1;
/** A long mix is heard in pieces from across it, not just its start. */
const LONG_SECONDS = 600;
const PIECE_SECONDS = 35;
const PIECES = [0.3, 0.55, 0.8];
/** An Ogg file's start holds the codec setup: a piece from later on decodes only behind it. */
const HEADER_BYTES = 65_536;
const TAIL_BYTES = 400_000;

/**
 * tracks: path -> measured row (see audio-features.js), or FAILED.
 * overrides: path -> what the GM corrected by hand ({tags, key, scale, at}); always wins.
 */
let data = { version: 1, tracks: {}, overrides: {} };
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

/** What the GM set by hand for a file, if anything. */
export const overrideFor = (path) => {
  const o = data.overrides[path];
  return o && (o.tags || Number.isInteger(o.key) || o.scale !== undefined) ? o : null;
};

/**
 * Correct the analysis by hand. Pass undefined for a field to leave it, null to go back to what
 * was heard.
 * @param {string} path
 * @param {{tags?: string[]|null, key?: number|null, scale?: string|null}} patch
 */
export async function setOverride(path, patch) {
  const next = { ...(data.overrides[path] ?? {}) };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete next[field];
    else next[field] = value;
  }
  next.at = Date.now();
  data.overrides[path] = next;
  changed();
  await save();
}

/** A file's musical key (see audio-features.js), or -1. */
export const keyOf = (path) => {
  const key = overrideFor(path)?.key;
  return Number.isInteger(key) ? key : (analysisFor(path)?.[9] ?? -1);
};

/** A file's tempo in beats per minute, or 0 when it has no clear beat or wasn't measured. */
export const tempoOf = (path) => analysisFor(path)?.[3] || 0;

/** A file's scale mode (see SCALES), or null. */
export function scaleOf(path) {
  const o = overrideFor(path);
  if (o?.scale !== undefined) return o.scale;
  const row = analysisFor(path);
  if (!row) return null;
  const f = features(row);
  return Number.isInteger(o?.key) ? detectScale(f.chroma, o.key) : f.scale;
}

/**
 * How intense a track sounds, 0 (quiet, sparse, no beat) to 1 (loud, busy, driving); null when
 * not measured yet.
 */
export function intensityOf(path) {
  const row = analysisFor(path);
  if (!row) return null;
  const f = features(row);
  if (f.energy <= -100) return null;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const value = 0.5 * clamp((f.flux - 0.14) / 0.08) + 0.3 * clamp((f.energy + 34) / 16) + 0.2 * clamp(f.pulse / 0.6);
  return Math.round(value * 100) / 100;
}

/** Volume multiplier (at most 1) that brings a loud file down to the library's usual loudness. */
export const levelFor = (path) => {
  const row = analysisFor(path);
  return row ? levelGain(row[1]) : 1;
};

/** Dead air at a file's start and end, in seconds. */
export function silenceFor(path) {
  const row = analysisFor(path);
  if (!row) return { lead: 0, tail: 0, duration: null };
  const f = features(row);
  return { lead: f.lead, tail: f.tail, duration: f.duration };
}

/** Skipping further in than this leaves too little of the track, or too much of it unheard. */
const MAX_PEAK_SECONDS = 90;

/**
 * Where a slow build reaches full strength, in seconds: 0 when it starts strong, is unknown, or
 * peaks so late that starting there would leave little of it.
 */
export const peakOf = (path) => {
  const row = analysisFor(path);
  if (!row) return 0;
  const { peak, duration } = features(row);
  return peak > 0 && peak <= MAX_PEAK_SECONDS && peak <= duration / 2 ? peak : 0;
};

/** An ambience file that has music in it. */
export const hasMusic = (path) => {
  const row = analysisFor(path);
  return row ? soundsLikeMusic(row) : false;
};

/** What was heard in a file, to tell music from noise: {duration (null when not heard), noise}. */
export const heardIn = (path) => {
  const row = analysisFor(path);
  return { duration: row?.[0] ?? null, noise: row ? soundsLikeNoise(row) : false };
};

/**
 * The files that sound most like this one.
 * @param {string} path
 * @param {string[]} candidates
 * @param {number} [limit]
 * @returns {Array<{path: string, score: number}>}
 */
export function similarTo(path, candidates, limit = 12) {
  const row = analysisFor(path);
  if (!row) return [];
  return candidates
    .filter((p) => p !== path)
    .map((p) => ({ path: p, row: analysisFor(p) }))
    .filter((c) => c.row)
    .map((c) => ({ path: c.path, score: similarity(row, c.row) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** A file's length in seconds, when known. */
export const durationOf = (path) => analysisFor(path)?.[0] ?? null;

/** Mood tags a music file earns by how it sounds. */
export function audioTagsFor(path, nameTags = []) {
  const tags = overrideFor(path)?.tags;
  if (tags) return [...tags];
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
  data = { version: 1, ...(await readSaved()) };
  loaded = true;
  changed();
}

/** The results already on disk (another GM's browser may have saved some). */
async function readSaved() {
  try {
    const response = await fetch(`${DIR}/${FILE}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return { tracks: {}, overrides: {} };
    const json = await response.json();
    return {
      tracks: json && typeof json.tracks === 'object' ? json.tracks : {},
      overrides: json && typeof json.overrides === 'object' ? json.overrides : {},
    };
  } catch {
    return { tracks: {}, overrides: {} };
  }
}

async function save() {
  // Keep what others saved meanwhile; this browser's newer results win.
  const saved = await readSaved();
  data.tracks = { ...saved.tracks, ...data.tracks };
  // A correction made in another browser meanwhile stays unless this one is newer.
  for (const [path, theirs] of Object.entries(saved.overrides)) {
    if ((data.overrides[path]?.at ?? 0) < (theirs?.at ?? 0)) data.overrides[path] = theirs;
  }
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  await FilePicker.createDirectory('data', DIR).catch(() => null);
  const file = new File([JSON.stringify(data)], FILE, { type: 'application/json' });
  await FilePicker.upload('data', DIR, file, {}, { notify: false });
}

let worker = null;
let nextJob = 0;
const jobs = new Map();

/** Measure in a worker when the browser allows one; otherwise here. */
function measure(samples, rate, duration, tail = null, sampled = false) {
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
  if (!worker) return Promise.resolve(analyzeSamples(samples, rate, { duration, tail, sampled }));
  const id = ++nextJob;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, samples, rate, duration, tail, sampled }, [samples.buffer, ...(tail ? [tail.buffer] : [])]);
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

/** Decode to mono at the analysis rate, keeping at most `maxSeconds` from `fromSample` on. */
async function decodeMono(bytes, { fromSample = 0, maxSeconds = MAX_SECONDS } = {}) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  const mix = (from, length) => {
    const out = new Float32Array(Math.max(0, length));
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const channel = audio.getChannelData(c);
      for (let i = 0; i < out.length; i++) out[i] += channel[from + i] / audio.numberOfChannels;
    }
    return out;
  };
  const length = Math.min(audio.length - fromSample, maxSeconds * RATE);
  // Cut short: keep the last seconds too, for the silence after the sound.
  const tailLength = Math.min(20 * RATE, audio.length - fromSample - length);
  return {
    mono: mix(fromSample, length),
    end: tailLength > 0 ? mix(audio.length - tailLength, tailLength) : null,
    seconds: audio.duration,
  };
}

async function fetchBytes(path, from, to) {
  const response = await fetch(path, { headers: { Range: `bytes=${from}-${to}` } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Where the next Ogg page starts in a chunk cut at a random byte. */
function oggPage(bytes) {
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 0x4f && bytes[i + 1] === 0x67 && bytes[i + 2] === 0x67 && bytes[i + 3] === 0x53) return i;
  }
  return -1;
}

/**
 * A piece from inside a file, decoded. An Ogg piece goes behind the file's header pages; what the
 * header decodes to itself is dropped again. An MP3 piece decodes on its own.
 */
async function decodePiece(path, header, headerSamples, from, to) {
  const chunk = await fetchBytes(path, from, to);
  if (!header) return (await decodeMono(chunk.buffer)).mono;
  const at = oggPage(chunk);
  if (at < 0) throw new Error('no Ogg page in piece');
  const joined = new Uint8Array(header.length + chunk.length - at);
  joined.set(header);
  joined.set(chunk.subarray(at), header.length);
  return (await decodeMono(joined.buffer, { fromSample: headerSamples })).mono;
}

function concat(parts) {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function analyzeStart(path, maxBytes) {
  const response = await fetch(path, maxBytes ? { headers: { Range: `bytes=0-${maxBytes - 1}` } } : {});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const total = Number(response.headers.get('Content-Range')?.split('/')[1]) || null;
  const buffer = await response.arrayBuffer();
  const bytes = buffer.byteLength;
  const start = new Uint8Array(buffer.slice(0, HEADER_BYTES));
  const { mono, end, seconds } = await decodeMono(buffer);
  // Only the start was fetched: estimate the whole length from the file size.
  const partial = response.status === 206 && total && total > bytes;
  const duration = partial ? (seconds * total) / bytes : seconds;
  if (!partial) return measure(mono, RATE, duration, end);

  const ogg = oggPage(start) === 0;
  const header = ogg ? start : null;
  let headerSamples = 0;
  if (ogg) {
    try {
      headerSamples = Math.round((await decodeMono(header.slice().buffer)).seconds * RATE);
    } catch {
      return measure(mono, RATE, duration);
    }
  }
  // The end of the file, for the silence after the sound.
  const tail = await decodePiece(path, header, headerSamples, Math.max(bytes, total - TAIL_BYTES), total - 1).catch(() => null);
  if (duration < LONG_SECONDS) return measure(mono, RATE, duration, tail);

  // A long mix: its start says little about the hour after it. Hear pieces from across it.
  const pieceBytes = Math.round((PIECE_SECONDS * total) / duration);
  const parts = [mono.subarray(0, PIECE_SECONDS * RATE)];
  for (const at of PIECES) {
    const from = Math.floor(total * at);
    const piece = await decodePiece(path, header, headerSamples, from, Math.min(total - 1, from + pieceBytes)).catch(() => null);
    if (piece?.length) parts.push(piece.subarray(0, PIECE_SECONDS * RATE));
  }
  if (parts.length < 2) return measure(parts[0], RATE, duration, tail);
  const pieces = [];
  for (const part of parts) pieces.push(await measure(part.slice(), RATE, duration, null, true));
  return combinePieces(await measure(concat(parts), RATE, duration, tail, true), pieces);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The connection or the server failed, not the file itself. */
const isConnectionError = (err) => err instanceof TypeError || /^HTTP (408|429|5\d\d)$/.test(err?.message ?? '');

/** Does the server answer at all? */
export const serverAnswers = () =>
  fetch(`modules/${MODULE_ID}/module.json`, { method: 'HEAD', cache: 'no-store' }).then(
    (r) => r.ok,
    () => false,
  );

const SERVER_CHECK_MS = 2000;
/** With the server up, a file that still won't load is the file's own trouble. */
const TRIES = 3;

/**
 * Listen to one file. While the server is out of reach it waits, so an outage never marks a file.
 * @param {string} path
 * @param {() => boolean} keepGoing
 * @returns {Promise<Array|number|null>} the measured row, FAILED, or null when stopped while waiting
 */
async function listenTo(path, keepGoing) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await analyzeFile(path);
    } catch (err) {
      if (!isConnectionError(err) || attempt >= TRIES) {
        console.debug(`${MODULE_ID} | could not analyze ${path}`, err);
        return FAILED;
      }
    }
    while (!(await serverAnswers())) {
      if (!keepGoing()) return null;
      await sleep(SERVER_CHECK_MS);
    }
  }
}

/**
 * Results shipped with Sounder for published music packs (Ivan Duch, Michael Ghelfi Studios, adventure
 * modules...), keyed by path with each file's size: a matching file is tagged without listening.
 * Built by tools/build-known-tracks.py.
 */
let known = null;
export function knownTracks() {
  known ??= fetch(`modules/${MODULE_ID}/data/known-tracks.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => (json && typeof json.tracks === 'object' ? json.tracks : {}))
    .catch(() => ({}));
  return known;
}

/** A file's size in bytes, from the server's headers; null when it won't say. */
async function sizeOf(path) {
  try {
    const response = await fetch(path, { method: 'HEAD' });
    const size = Number(response.headers.get('content-length'));
    return response.ok && size > 0 ? size : null;
  } catch {
    return null;
  }
}

/** Shipped results by content key ("size:hash"), for files copied or renamed out of a pack. */
let byKey = null;
async function shippedByKey() {
  byKey ??= knownTracks().then((tracks) => {
    const map = new Map();
    for (const [size, row, hash] of Object.values(tracks)) if (hash && isCurrent(row)) map.set(`${size}:${hash}`, row);
    return map;
  });
  return byKey;
}

/** A file's first KEY_BYTES and its full size, from one small ranged request. */
async function headOf(path) {
  try {
    const response = await fetch(path, { headers: { Range: `bytes=0-${KEY_BYTES - 1}` } });
    if (!response.ok || !response.body) return null;
    // "bytes 0-65535/2484024" on a ranged answer; a server that ignores ranges sends the whole file.
    const size = Number(response.headers.get('content-range')?.split('/')[1] ?? (response.status === 200 ? response.headers.get('content-length') : NaN));
    const head = new Uint8Array(KEY_BYTES);
    let got = 0;
    const reader = response.body.getReader();
    while (got < KEY_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.length, KEY_BYTES - got);
      head.set(value.subarray(0, take), got);
      got += take;
    }
    reader.cancel().catch(() => {});
    return size > 0 ? { head: head.subarray(0, got), size } : null;
  } catch {
    return null;
  }
}

/** The shipped result for a copy of a known file under another name: same size and same first 64 KB. */
async function shippedByContent(path) {
  const known = await shippedByKey();
  if (!known.size) return null;
  const file = await headOf(path);
  return file ? (known.get(contentKey(file.head, file.size)) ?? null) : null;
}

/** The shipped result for this file, when it is the same file (same path and size) and current. */
export async function shippedResult(path, { tracks, size } = {}) {
  const entry = (tracks ?? (await knownTracks()))[path];
  if (!Array.isArray(entry) || !isCurrent(entry[1])) return null;
  return (size ?? (await sizeOf(path))) === entry[0] ? entry[1] : null;
}

/**
 * Listen to every local playlist file not analyzed yet: music first (its mood tags matter most),
 * then ambience, then effects. One file at a time with a pause, so play doesn't stutter.
 * @param {{force?: boolean}} [options] force: listen to everything again
 */
/**
 * Files the analysis listens to. Syrinscape can't be read; dScryb's thousands of tracks stream from
 * its server and its names and tags describe them; effects from sound modules' folders (thousands of
 * short creature takes) aren't worth the listening. The analyzer window counts the same files.
 */
export const worthListening = (i) =>
  !!i.path && !['syrinscape', 'dscryb'].includes(i.source) && !(i.source === 'folder' && i.kind === 'sfx');

/**
 * @param {{force?: boolean, manual?: boolean}} [options] manual: the GM asked for it in the analyzer,
 *   so it runs even with the background listening setting off
 */
export async function analyzeLibrary({ force = false, manual = false } = {}) {
  if (status.running || !game.user.isGM) return;
  if (!loaded) await loadAnalysis();
  const order = { music: 0, sting: 1, ambience: 2, sfx: 3 };
  const files = [...new Map(getLibrary().filter(worthListening).map((i) => [i.path, i])).values()];
  const queue = files
    .filter((i) => force || needsListening(i.path))
    .sort((a, b) => (order[a.kind] ?? 4) - (order[b.kind] ?? 4))
    .map((i) => i.path);
  if (!queue.length) return;
  stopRequested = false;
  // Count the whole library, so after a reload it reads "214 of 1322", not "3 of 1111".
  Object.assign(status, { running: true, done: files.length - queue.length, total: files.length });
  Hooks.callAll(`${MODULE_ID}.analysisProgress`, analysisStatus());
  console.log(`${MODULE_ID} | listening to ${queue.length} of ${files.length} tracks in the background`);
  let unsaved = 0;
  const keepGoing = () => !stopRequested && (getSetting(SETTINGS.audioAnalysis) || force || manual);
  try {
    for (const path of queue) {
      if (!keepGoing()) break;
      // A file Sounder ships results for needs no listening: a size check is enough.
      // Then by content, for a copy under another name; only a truly unknown file is listened to.
      const shipped = (await shippedResult(path)) ?? (await shippedByContent(path));
      const result = shipped ?? (await listenTo(path, keepGoing));
      if (result === null) break;
      data.tracks[path] = result;
      status.done += 1;
      unsaved += 1;
      if (unsaved >= 10) {
        unsaved = 0;
        await save().catch((err) => console.warn(`${MODULE_ID} | saving audio analysis failed`, err));
        changed();
      }
      if (status.done % 5 === 0) Hooks.callAll(`${MODULE_ID}.analysisProgress`, analysisStatus());
      await sleep(shipped ? 0 : document.hidden ? 100 : 350);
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
