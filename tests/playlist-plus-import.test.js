import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertScape, matchScape, replacePlaylistPlusLinks } from '../scripts/playlist-plus-import.js';

const sounds = {
  'P1:a': { name: 'Dark Swamp', path: 'amb/dark-swamp.ogg', uuid: 'Playlist.P1.PlaylistSound.a', volume: 0.4 },
  'P1:b': { name: 'Frog Croak', path: 'fx/frog.ogg', uuid: 'Playlist.P1.PlaylistSound.b' },
};
const sound = (p, s) => sounds[`${p}:${s}`] ?? (p === 'P2' ? sounds[`P1:${s}`] : null);

test('a Playlist Plus soundscape becomes a Sounder soundscape', () => {
  const { scape, skipped } = convertScape(
    {
      id: 'abc',
      name: 'Hex 8.29 — Stormy Hill',
      musicPlaylistId: 'MUSIC',
      ambient: [
        { source: 'native', playlistId: 'P1', soundId: 'a' },
        { source: 'native', playlistId: 'P2', soundId: 'a' },
        { source: 'native', playlistId: 'P1', soundId: 'gone' },
        { source: 'youtube', playlistId: 'Y', trackId: 't' },
      ],
      effects: [{ source: 'native', playlistId: 'P1', soundId: 'b' }],
      syrinscape: [
        { type: 'element', id: '123', name: 'Wind', subType: 'element' },
        { type: 'element', id: 'e:456', name: 'Thunder', subType: 'oneshot' },
        { type: 'mood', id: 'm:9', name: 'Storm' },
      ],
    },
    { sound, tags: () => new Set(['swamp']) },
  );
  assert.equal(scape.id, 'abc');
  assert.equal(scape.music.playlistId, 'MUSIC');
  assert.deepEqual(scape.layers, [{ name: 'Dark Swamp', src: 'amb/dark-swamp.ogg', ref: 'Playlist.P1.PlaylistSound.a', volume: 0.4 }]);
  assert.deepEqual(scape.oneShots.map((o) => o.srcs[0]), ['fx/frog.ogg', 'syrinscape:e:456']);
  assert.deepEqual(scape.syrinscape, { mood: { sid: 'm:9', name: 'Storm' }, layers: [{ sid: 'e:123', name: 'Wind' }] });
  assert.equal(scape.icon, 'fa-solid fa-frog');
  // A missing native sound and a YouTube track can't come along.
  assert.equal(skipped, 2);
});

test('the journal picks its soundscape: hex number, then name, then the only one', () => {
  const tors = [{ id: '1', name: 'Tors of Levenies' }, { id: '2', name: 'הקס 8.29 — גבעה סוערת' }, { id: '3', name: 'הקס 10.26 — כפרי' }];
  assert.equal(matchScape(tors, { journalName: 'Hex 8.29' }).id, '2');
  assert.equal(matchScape(tors, { journalName: 'Tors of Levenies' }).id, '1');
  assert.equal(matchScape(tors, { journalName: 'Hex 1.1', label: 'tors of levenies' }).id, '1');
  assert.equal(matchScape(tors, { journalName: 'Somewhere' }), null);
  assert.equal(matchScape([{ id: '9', name: 'Lonely' }], { journalName: 'Anything' }).id, '9');
  assert.equal(matchScape([], {}), null);
});

test('Playlist Plus macro links become Sounder links; other macros stay', () => {
  const html =
    '<p class="claude-sound"><strong>פסקול:</strong> @UUID[Macro.FInJtIAaLrFgUUe4]{▶ נגן את ״הקס 8.29״} (מוזיקה ואווירה, דרך פלייליסט פלוס)</p>' +
    '<p>Trap: @UUID[Macro.AAAAAAAAAAAAAAAA]{B4 - Toggle Floor} via Playlist Plus stays</p>' +
    '<p>@UUID[Macro.BBBBBBBBBBBBBBBB] (via Playlist Plus)</p>';
  const scapes = { FInJtIAaLrFgUUe4: { id: 'S1', name: 'Hex 8.29' }, BBBBBBBBBBBBBBBB: { id: 'S2', name: 'Lonely {Cave}' } };
  const { html: out, replaced } = replacePlaylistPlusLinks(html, (id) => scapes[id] ?? null);
  assert.equal(replaced, 2);
  assert.ok(out.includes('@Sounder[S1]{▶ נגן את ״הקס 8.29״} (מוזיקה ואווירה, דרך Sounder)'));
  // A link without a label gets the soundscape's name.
  assert.ok(out.includes('@Sounder[S2]{Lonely Cave} (via Sounder)'));
  // Not a Playlist Plus macro: untouched, including its text.
  assert.ok(out.includes('@UUID[Macro.AAAAAAAAAAAAAAAA]{B4 - Toggle Floor} via Playlist Plus stays'));
  assert.equal(replacePlaylistPlusLinks(out, (id) => scapes[id] ?? null).replaced, 0);
});
