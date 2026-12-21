import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePlaylist, wait } from './foundry-stand-in.js';
import { analysisFailed, analysisStatus, analyzeLibrary, stopAnalysis } from '../scripts/audio-analysis.js';
import { invalidateLibrary } from '../scripts/library.js';
import { registerSettings } from '../scripts/settings.js';

registerSettings();
makePlaylist('Songs', [{ name: 'Song' }]);
invalidateLibrary();
const SONG = 'music/Song.ogg';

let online = true;
let songStatus = 200;
globalThis.OfflineAudioContext = class {
  async decodeAudioData() {
    throw new DOMException('Unable to decode audio data', 'EncodingError');
  }
};
globalThis.fetch = async (url) => {
  if (!online) throw new TypeError('Failed to fetch');
  if (!String(url).includes('Song')) return new Response('{}');
  return songStatus === 200 ? new Response(new Uint8Array(8)) : new Response(null, { status: songStatus });
};

test('losing the connection pauses the listening instead of giving up on the track', async () => {
  online = false;
  const run = analyzeLibrary();
  await wait(200);
  assert.equal(analysisFailed(SONG), false);
  assert.equal(analysisStatus().running, true, 'it waits for the server');
  stopAnalysis();
  await run;
  assert.equal(analysisFailed(SONG), false, 'Stop works while waiting, and the track stays to be heard');
});

test('it carries on once the server is back; a file that really is broken is still marked', async () => {
  online = false;
  const run = analyzeLibrary();
  await wait(200);
  online = true;
  await run;
  assert.equal(analysisFailed(SONG), true);
});

test('one file the server keeps failing on does not hold up the rest', async () => {
  songStatus = 500;
  await analyzeLibrary({ force: true });
  assert.equal(analysisFailed(SONG), true);
});
