import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soundscapeTagWeights, suggestSpotEffects, variantBase } from '../scripts/spot-suggest.js';

const sfx = (name, tags, extra = {}) => ({
  uuid: `u-${name}`,
  name,
  kind: 'sfx',
  tags,
  path: `sfx/${name}.ogg`,
  playlistName: 'Nature SFX',
  ...extra,
});

const LIBRARY = [
  sfx('Frog Croak 01', ['swamp']),
  sfx('Frog Croak 02', ['swamp']),
  sfx('Bird Call 01', ['day', 'forest'], { playlistName: 'Birds' }),
  sfx('Heron', ['swamp', 'water'], { playlistName: 'Birds' }),
  sfx('Frog Croak 01', ['swamp'], { playlistName: 'Other Pack', path: 'other/frog-croak-01.ogg' }),
  sfx('Bog Mummy', ['swamp'], { playlistName: 'Story' }),
  sfx('Sword Clash Splash', ['combat', 'swamp']),
  sfx('Cave Drip', ['cave']),
  { ...sfx('Swamp Theme', ['swamp']), kind: 'music' },
  { uuid: 'syrinscape:e:9', name: 'Mosquito', kind: 'sfx', tags: ['swamp'], path: null, source: 'syrinscape', playlistName: 'Marsh' },
];

test('variant names collapse to one base', () => {
  assert.equal(variantBase('Bird Call 03b'), 'bird call');
  assert.equal(variantBase('bird_call-07.ogg'), 'bird call');
  assert.equal(variantBase('Owl (Var 2)'), 'owl');
});

test('a swamp soundscape gets swamp effects, variants grouped, no fight sounds', () => {
  const weights = soundscapeTagWeights({ name: 'Murky Swamp', layers: [] });
  const picks = suggestSpotEffects(LIBRARY, weights, { limit: 4 });
  const names = picks.map((p) => p.name);
  assert.ok(names.includes('Frog Croak'));
  assert.deepEqual(picks.find((p) => p.name === 'Frog Croak').srcs, ['sfx/Frog Croak 01.ogg', 'sfx/Frog Croak 02.ogg', 'other/frog-croak-01.ogg']);
  assert.ok(!names.includes('Bog Mummy'), 'story events that only share the place are not ambient cues');
  assert.ok(!names.includes('Sword Clash Splash'), 'no fight sounds in a calm place');
  assert.ok(!names.includes('Cave Drip'), 'nothing from other places');
  assert.ok(!names.includes('Swamp Theme'), 'only one-shot effects');
  const mosquito = picks.find((p) => p.name === 'Mosquito');
  assert.deepEqual(mosquito?.srcs, ['syrinscape:e:9'], 'Syrinscape one-shots are used by uuid');
});

test('fight soundscapes may use fight sounds; known sources are skipped; no place means no picks', () => {
  const fight = suggestSpotEffects(LIBRARY, soundscapeTagWeights({ name: 'Swamp Battle' }), { limit: 6 });
  assert.ok(fight.some((p) => p.name === 'Sword Clash Splash'));
  const again = suggestSpotEffects(LIBRARY, soundscapeTagWeights({ name: 'Swamp' }), {
    exclude: ['sfx/Frog Croak 01.ogg', 'sfx/Frog Croak 02.ogg', 'other/frog-croak-01.ogg'],
  });
  assert.ok(!again.some((p) => p.name === 'Frog Croak'));
  assert.deepEqual(suggestSpotEffects(LIBRARY, soundscapeTagWeights({ name: 'Untitled' })), []);
});

test('layer tags come from the library item when known', () => {
  const lookup = (uuid) => (uuid === 'amb-1' ? { tags: ['cave', 'dark'] } : null);
  const weights = soundscapeTagWeights({ name: 'Somewhere', layers: [{ ref: 'amb-1', name: 'Loop A' }] }, lookup);
  assert.equal(weights.get('cave'), 1);
  assert.ok(suggestSpotEffects(LIBRARY, weights).some((p) => p.name === 'Cave Drip'));
});

test('cues are read from the sound name', async () => {
  const { cuesIn } = await import('../scripts/spot-suggest.js');
  assert.deepEqual(cuesIn('Distant Wolf Howl 02'), ['wolves']);
  assert.deepEqual(cuesIn('Cure Wounds'), []);
  assert.deepEqual(cuesIn('Water Drip In Cave').sort(), ['drips']);
});

test('events, spells and near-duplicates are left out', async () => {
  const { cuesIn } = await import('../scripts/spot-suggest.js');
  assert.deepEqual(cuesIn('Acid Splash'), []);
  assert.deepEqual(cuesIn('Blessing of the Raven Queen'), []);
  assert.deepEqual(cuesIn('Creaking Door'), ['footsteps']);
  const lib = [
    sfx('Creaking Door', ['tavern']),
    sfx('Door Creaking Open', ['tavern'], { playlistName: 'Other' }),
    sfx('Laughter', ['tavern']),
  ];
  const names = suggestSpotEffects(lib, soundscapeTagWeights({ name: 'Tavern' })).map((p) => p.name);
  assert.equal(names.filter((n) => /door/i.test(n)).length, 1);
  assert.ok(names.includes('Laughter'));
});

test('long files are not suggested as spot effects', () => {
  const weights = soundscapeTagWeights({ name: 'Swamp' });
  const all = suggestSpotEffects(LIBRARY, weights, { limit: 4 });
  assert.ok(all.length);
  assert.deepEqual(suggestSpotEffects(LIBRARY.map((i) => ({ ...i, duration: 120 })), weights, { limit: 4 }), []);
});
