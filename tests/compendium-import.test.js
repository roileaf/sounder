import test from 'node:test';
import assert from 'node:assert/strict';
import './foundry-stand-in.js';

const { ensureWorldTrack, loadCompendiumSounds, resetCompendiumSounds } = await import('../scripts/compendium-sounds.js');

test('a compendium track is copied into the world once, without opening the Playlists tab', async () => {
  const path = 'modules/pack/calm.ogg';
  const before = { packs: game.packs, playlists: game.playlists, folders: game.folders, config: globalThis.CONFIG };
  const world = [];
  const created = [];
  let opened = 0;
  const source = { name: 'Loops', sounds: [{ _id: 's1', name: 'Calm', path }] };
  const pack = {
    collection: 'mod.pack',
    title: 'Pack',
    documentName: 'Playlist',
    metadata: { packageType: 'world' },
    getIndex: async () => [{ _id: 'p1', name: 'Loops', mode: 0, sounds: source.sounds }],
    getDocument: async (id) => (id === 'p1' ? source : null),
  };
  game.packs = Object.assign([pack], { get: (id) => (id === pack.collection ? pack : undefined) });
  game.folders = [{ id: 'f1', type: 'Playlist', getFlag: () => true }];
  game.playlists = Object.assign(world, {
    fromCompendium: (doc) => ({ name: doc.name, sounds: doc.sounds }),
    importFromCompendium: async () => void opened++,
  });
  globalThis.CONFIG = {
    ...before.config,
    Playlist: {
      documentClass: {
        create: async (data, options) => {
          created.push({ data, options });
          world.push(data);
          return data;
        },
      },
    },
  };
  await game.settings.set('sounder', 'compendiumPlaylists', true);
  try {
    resetCompendiumSounds();
    const [row] = await loadCompendiumSounds();
    const track = await ensureWorldTrack(row.uuid);
    assert.equal(track.path, path);
    assert.equal(created[0].data.folder, 'f1');
    assert.equal(created[0].options.fromCompendium, true);
    assert.equal(await ensureWorldTrack(row.uuid), track, 'the copy is used again');
    assert.equal(created.length, 1);
    assert.equal(opened, 0);
  } finally {
    resetCompendiumSounds();
    Object.assign(game, { packs: before.packs, playlists: before.playlists, folders: before.folders });
    globalThis.CONFIG = before.config;
  }
});
