import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { currentSuggestion, registerAutomation } from '../scripts/automation.js';
import { directorPool, invalidateLibrary } from '../scripts/library.js';
import { addBans, banRows, bannedKeys, normalizeBans, removeBans } from '../scripts/never-suggest.js';
import * as service from '../scripts/service.js';
import { getActiveState, getSetting, getSoundscapes, registerSettings } from '../scripts/settings.js';

registerSettings();
registerAutomation();
const forest = { id: 'forest', name: 'Dark Forest', active: true, getFlag: () => null, playlist: null };
const cave = { ...forest, id: 'cave', name: 'Forest Cave' };
game.scenes = Object.assign([forest, cave], { active: forest, get: (id) => [forest, cave].find((s) => s.id === id) });
const [walk, grove] = makePlaylist('Exploration', [{ name: 'Forest Walk' }, { name: 'Forest Grove' }]);
const [drums, steel] = makePlaylist('Combat', [{ name: 'Battle Drums' }, { name: 'Clash of Steel' }]);
invalidateLibrary();

const item = (track) => ({ path: track.path, name: track.name, uuid: track.uuid });
const pooled = () => directorPool().map((i) => i.name);

beforeEach(async () => {
  endCombat();
  game.scenes.active = forest;
  await service.stopMusic();
  await setFromElsewhere('neverSuggest', {});
  await setFromElsewhere('neverSuggestButton', true);
  await setFromElsewhere('soundscapes', []);
  await setFromElsewhere('activeState', {});
  await wait(10);
});

test('the list keeps sounds for one scene or everywhere, and lets them back in', () => {
  let bans = addBans({}, [{ path: 'a.ogg', name: 'A' }], 'forest');
  assert.deepEqual([...bannedKeys(bans, 'forest')], ['a.ogg']);
  assert.deepEqual([...bannedKeys(bans, 'cave')], []);
  bans = addBans(bans, [{ path: 'a.ogg', name: 'A' }, { uuid: 'syrinscape:e:1', name: 'S' }]);
  assert.deepEqual(banRows(bans), [
    { key: 'a.ogg', name: 'A', scene: null },
    { key: 'syrinscape:e:1', name: 'S', scene: null },
  ], 'everywhere replaces the scene row');
  bans = removeBans(bans, [{ key: 'a.ogg', scene: null }]);
  assert.deepEqual([...bannedKeys(bans, 'forest')], ['syrinscape:e:1']);
  assert.deepEqual(normalizeBans(null), { everywhere: {}, scenes: {} });
});

test('the director never picks what is left out, on that scene only', async () => {
  await setFromElsewhere('neverSuggest', addBans({}, [item(walk)], 'forest'));
  assert.equal(currentSuggestion().music.item.name, 'Forest Grove');
  assert.ok(!pooled().includes('Forest Walk'));
  game.scenes.active = cave;
  assert.ok(pooled().includes('Forest Walk'));
});

test('the same file stays out from every playlist it is in', async () => {
  const [copy] = makePlaylist('Copies', [{ name: 'Walk again', path: walk.path }]);
  invalidateLibrary();
  await setFromElsewhere('neverSuggest', addBans({}, [item(walk)]));
  assert.ok(!pooled().includes(copy.name));
});

test('a fight skips it too', async () => {
  await setFromElsewhere('neverSuggest', addBans({}, [item(drums)]));
  await fire('updateCombat', makeCombat({ previous: { round: 0 } }), { round: 1 });
  assert.equal(drums.playing, false);
  assert.equal(steel.playing, true);
});

test('turning the setting off uses everything again and keeps the list', async () => {
  await setFromElsewhere('neverSuggest', addBans({}, [item(walk)]));
  await setFromElsewhere('neverSuggestButton', false);
  assert.ok(pooled().includes('Forest Walk'));
  assert.equal(banRows(getSetting('neverSuggest')).length, 1);
});

test("a soundscape the director built plays without what was left out since, and stays as saved", async () => {
  const rain = { id: 'rain', name: 'Rain', src: 'rain.ogg', volume: 0.5, enabled: true };
  const wind = { ...rain, id: 'wind', name: 'Wind', src: 'wind.ogg' };
  await service.buildSceneSoundscape({ play: false });
  const [built] = getSoundscapes();
  await setFromElsewhere('soundscapes', [{ ...built, layers: [rain, wind], music: { trackUuid: walk.uuid } }]);
  await setFromElsewhere('neverSuggest', addBans({}, [item(walk), { path: 'rain.ogg', name: 'Rain' }]));
  await service.buildSceneSoundscape();
  assert.equal(getActiveState().id, built.id);
  assert.deepEqual(getActiveState().off, ['rain']);
  assert.equal(walk.playing, false);
  assert.equal(grove.playing, true, 'the next best fit plays instead');
  assert.equal(getSoundscapes()[0].layers.length, 2);
});
