import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlaylistAmbience } from '../scripts/playlist-ambience.js';

test('scene playlist: everything but music is ambience', () => {
  assert.equal(isPlaylistAmbience({ playlistId: 's', kind: 'ambience' }, 's'), true);
  assert.equal(isPlaylistAmbience({ playlistId: 's', kind: 'sfx' }, 's'), true);
  assert.equal(isPlaylistAmbience({ playlistId: 's', kind: 'music' }, 's'), false);
});

test('scene playlist, untagged: goes by channel', () => {
  assert.equal(isPlaylistAmbience({ playlistId: 's', channel: 'environment' }, 's'), true);
  assert.equal(isPlaylistAmbience({ playlistId: 's', channel: 'music' }, 's'), false);
});

test('other playlists: a looping effect is ambience, a looping song is not', () => {
  assert.equal(isPlaylistAmbience({ playlistId: 'x', kind: 'sfx', repeat: true }, null), true);
  assert.equal(isPlaylistAmbience({ playlistId: 'x', channel: 'environment', repeat: true }, null), true);
  assert.equal(isPlaylistAmbience({ playlistId: 'x', kind: 'music', repeat: true }, null), false);
  assert.equal(isPlaylistAmbience({ playlistId: 'x', channel: 'music', repeat: true }, null), false);
});

test('other playlists: one-shots only when tagged ambience', () => {
  assert.equal(isPlaylistAmbience({ playlistId: 'x', kind: 'ambience' }, 's'), true);
  assert.equal(isPlaylistAmbience({ playlistId: 'x', kind: 'sfx' }, 's'), false);
  assert.equal(isPlaylistAmbience({ playlistId: 'x', channel: 'environment' }, null), false);
});
