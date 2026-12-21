import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { endCombat, fire, makeCombat, makePlaylist, setFromElsewhere, wait } from './foundry-stand-in.js';
import { currentSuggestion, cycleSuggestion, registerAutomation, suggestionResting, suggestionTaken } from '../scripts/automation.js';
import { invalidateLibrary } from '../scripts/library.js';
import * as service from '../scripts/service.js';
import { getActiveState, registerSettings } from '../scripts/settings.js';

const stored = new Map();
globalThis.sessionStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, v) };

registerSettings();
registerAutomation();
const forest = { id: 'forest', name: 'Dark Forest', active: true, getFlag: () => null, playlist: null };
game.scenes = Object.assign([forest], { active: forest, get: () => forest });
const songs = makePlaylist('Exploration', [{ name: 'Forest Walk' }, { name: 'Forest Grove' }, { name: 'Forest Path' }]);
const [birds, leaves] = makePlaylist('Ambience', [{ name: 'Forest Birds Ambience' }, { name: 'Forest Leaves Ambience' }]);
invalidateLibrary();

const offer = () => currentSuggestion({ cycled: true });
const take = async () => {
  const pick = offer();
  suggestionTaken();
  await service.applySuggestion({
    musicUuid: pick.music?.item.uuid ?? null,
    ambienceUuids: pick.ambience.map((r) => r.item.uuid),
    keepAmbience: pick.keepAmbience,
  });
  const track = songs.find((t) => t.uuid === pick.music.item.uuid);
  await fire('updatePlaylistSound', track, { playing: true }, {}, 'gm');
  await wait(5);
  return pick;
};

beforeEach(async () => {
  await service.stopMusic();
  await setFromElsewhere('activeState', {});
});

test('taking suggestions goes through everything before any music comes back', async () => {
  const taken = [];
  for (let i = 0; i < 3; i++) taken.push((await take()).music.item.name);
  assert.equal(new Set(taken).size, 3, taken.join(', '));
  assert.equal(offer().music.item.name, taken[0], 'then the one played longest ago');
});

test('the ambience taken once stays under new music instead of being offered again', async () => {
  const first = await take();
  assert.equal(first.ambience.length > 0, true);
  const playing = getActiveState().extra.map((l) => l.ref);
  const next = await take();
  assert.equal(next.ambience.length, 0);
  assert.deepEqual(getActiveState().extra.map((l) => l.ref), playing);
});

test('stepping on offers other ambience, and taking it replaces the old', async () => {
  await service.toggleLayer(birds.uuid);
  assert.equal(offer().keepAmbience, true);
  while (offer().keepAmbience) cycleSuggestion();
  await take();
  assert.deepEqual(getActiveState().extra.map((l) => l.ref), [leaves.uuid]);
  assert.equal(offer().keepAmbience, true, 'and it starts from the top again');
});

test('autopilot still takes the best', async () => {
  const best = currentSuggestion().music.item.uuid;
  await service.playMusic(best);
  assert.equal(currentSuggestion().music.item.uuid, best);
});

test('a reload does not bring back what was just used', async () => {
  const { item } = (await take()).music;
  await service.stopMusic();
  const reloaded = await import('../scripts/automation.js?reload');
  assert.notEqual(reloaded.currentSuggestion({ cycled: true }).music.item.uuid, item.uuid);
});

test('a used suggestion goes quiet until something changes', async () => {
  assert.equal(suggestionResting(), false, 'nothing plays');
  await take();
  assert.equal(suggestionResting(), true);
  cycleSuggestion();
  assert.equal(suggestionResting(), false, 'the GM asked for another');
  await take();
  assert.equal(suggestionResting(), true);
  makeCombat();
  assert.equal(suggestionResting(), false, 'a fight started');
  endCombat();
  assert.equal(suggestionResting(), true, 'and ended, with the same music on');
  game.scenes.active = { ...forest, id: 'cave' };
  assert.equal(suggestionResting(), false, 'another scene');
  game.scenes.active = forest;
  await service.stopMusic();
  assert.equal(suggestionResting(), false, 'the music stopped');
  await take();
  await setFromElsewhere('suggestionRest', false);
  assert.equal(suggestionResting(), false, 'switched off');
  await setFromElsewhere('suggestionRest', true);
});
