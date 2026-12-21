import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { makePlaylist } from './foundry-stand-in.js';
import { normalizeSoundscape } from '../scripts/model.js';
import { registerSettings } from '../scripts/settings.js';
import { ServerGone, checkSounds, gatherSounds } from '../scripts/sound-check.js';

registerSettings();
makePlaylist('Forest', [{ name: 'Birds' }, { name: 'Wolf' }, { name: 'Far', path: 'https://elsewhere.example/far.ogg' }]);
const scape = normalizeSoundscape({
  id: 'bog',
  name: 'Bog',
  layers: [{ name: 'Rain', src: 'rain.ogg' }, { name: 'Birds', src: 'music/Birds.ogg' }],
  oneShots: [{ name: 'Frogs', srcs: ['frogs/*.ogg', 'syrinscape:e:1', 'dscryb:Sword Clash'] }],
  music: { trackUuid: 'Playlist.gone.PlaylistSound.gone' },
});
globalThis.fromUuid = async (uuid) => fromUuidSync(uuid);

let online = true;
let gone = [];
let frogs = ['frogs/1.ogg'];
foundry.applications.apps.FilePicker.implementation.browse = async () => ({ files: frogs });
globalThis.fetch = async (url) => {
  if (!online || String(url).startsWith('https:')) throw new TypeError('Failed to fetch');
  return new Response(null, { status: gone.includes(url) ? 404 : 200 });
};
const check = (options) => checkSounds({ playlists: game.playlists, soundscapes: [scape], ...options });

beforeEach(() => {
  online = true;
  gone = [];
  frogs = ['frogs/1.ogg'];
});

test('each file is looked for once, however many things use it; streamed sounds have none', () => {
  const { files, links } = gatherSounds(game.playlists, [scape]);
  assert.deepEqual([...files.keys()].sort(), ['frogs/*.ogg', 'https://elsewhere.example/far.ogg', 'music/Birds.ogg', 'music/Wolf.ogg', 'rain.ogg']);
  assert.deepEqual(files.get('music/Birds.ogg').map((u) => u.name), ['Forest', 'Bog']);
  assert.equal(links.length, 1);
});

test('missing files are listed with everything that uses them, and so is deleted music', async () => {
  gone = ['music/Birds.ogg'];
  frogs = [];
  const result = await check();
  assert.deepEqual(result.broken.map((b) => b.path).sort(), ['frogs/*.ogg', 'music/Birds.ogg', null].sort());
  assert.equal(result.broken.find((b) => b.path === 'music/Birds.ogg').uses.length, 2);
  assert.equal(result.unknown, 1, "a site that won't answer is not called broken");
});

test('with the server gone it says nothing about the files', async () => {
  online = false;
  await assert.rejects(check(), ServerGone);
});

test('closing the window ends the check', async () => {
  assert.equal(await check({ keepGoing: () => false }), null);
});
