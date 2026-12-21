import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creatureWords, suggestCreatureEffects } from '../scripts/spot-suggest.js';

const sfx = (name, extra = {}) => ({ kind: 'sfx', name, uuid: `u-${name}`, path: `fx/${name}.ogg`, tags: [], ...extra });
const syr = (name, soundset) => ({ kind: 'sfx', name, uuid: `syrinscape:e:${name}`, source: 'syrinscape', playlistName: soundset, tags: [] });

test('creature words come from names and PF2e traits, translated to the names sounds go by', () => {
  const words = creatureWords([
    { name: 'Boggard Scout', traits: ['boggard', 'humanoid', 'amphibious'] },
    { name: 'Zombie Shambler', traits: ['undead', 'zombie', 'mindless'] },
  ]);
  for (const w of ['boggard', 'frog', 'croak', 'zombie', 'undead', 'ghoul']) assert.ok(words.has(w), w);
  for (const w of ['scout', 'humanoid', 'amphibious', 'mindless']) assert.ok(!words.has(w), w);
});

test('"giant" in a name is a size, as a trait it is the creature', () => {
  assert.ok(!creatureWords([{ name: 'Giant Rat', traits: ['animal'] }]).has('ogre'));
  assert.ok(creatureWords([{ name: 'Hill Giant', traits: ['giant', 'humanoid'] }]).has('ogre'));
  assert.ok(creatureWords([{ name: 'Giant Rat', traits: ['animal'] }]).has('rat'));
});

test('creature effects match by name, or by a Syrinscape soundset plus a creature noise', () => {
  const words = creatureWords([{ name: 'Wolf', traits: ['animal'] }, { name: 'Boggard Warrior', traits: ['boggard'] }]);
  const items = [
    sfx('Wolf Howl 01'),
    sfx('Wolf Howl 02'),
    sfx('Wolf Bite'),
    syr('Growl 2', 'Wolves of the North'),
    syr('Door Slam', 'Wolves of the North'),
    syr('Bullfrog Croak', 'Swamp'),
    sfx('Owl Hoot'),
  ];
  const out = suggestCreatureEffects(items, words, { limit: 4 });
  const names = out.map((e) => e.name);
  assert.ok(names.includes('Wolf Howl'));
  assert.equal(out.find((e) => e.name === 'Wolf Howl').srcs.length, 2);
  assert.ok(out.some((e) => e.srcs.includes('syrinscape:e:Growl 2')));
  assert.ok(out.some((e) => e.creature === 'frog' || e.creature === 'croak' || e.creature === 'bullfrog'));
  assert.ok(!out.some((e) => e.srcs.some((s) => /Bite|Door|Owl/.test(s))));
});

test('a bite counts in a fight', () => {
  const words = creatureWords([{ name: 'Wolf' }]);
  const out = suggestCreatureEffects([sfx('Wolf Bite')], words, { fight: true });
  assert.equal(out.length, 1);
});

test('no creatures, no effects', () => {
  assert.deepEqual(suggestCreatureEffects([sfx('Wolf Howl')], new Map()), []);
});

import { mergeKin, systemTraits } from '../scripts/spot-suggest.js';
import { biomeOf, intensityFit } from '../scripts/director.js';

test('traits are read from any system', () => {
  assert.deepEqual(systemTraits({ traits: { value: ['undead', 'zombie'] } }), ['undead', 'zombie']);
  // D&D 5e: "fiend (demon)"
  assert.deepEqual(systemTraits({ details: { type: { value: 'fiend', subtype: 'demon' } } }).sort(), ['demon', 'fiend']);
  assert.deepEqual(systemTraits({ details: { type: { value: 'custom', custom: 'Swamp Thing' } } }).sort(), ['custom', 'swamp thing']);
  assert.deepEqual(systemTraits({ creatureType: 'Beast, Wolf' }).sort(), ['beast', 'wolf']);
  assert.deepEqual(systemTraits({}), []);
});

test("the GM's rows sit over the built-in ones; an empty row hides one", () => {
  const kin = mergeKin({ boggard: ['frog'], fiend: [], 'Mi-Go': 'fungus, buzz' });
  assert.deepEqual(kin.boggard, ['frog']);
  assert.equal(kin.fiend, undefined);
  assert.deepEqual(kin['mi-go'], ['fungus', 'buzz']);
  assert.ok(kin.undead.includes('zombie'));
});

test('a custom row links a creature to sounds', () => {
  const words = creatureWords([{ name: 'Mi-Go', traits: ['aberration'] }], mergeKin({ 'mi-go': ['buzz'], go: ['buzz'] }));
  assert.ok(words.has('buzz'));
});

test('quiet scenes push loud music down; fights pull it up', () => {
  const ctx = (tags, combat = false) => ({ tags: new Map(tags), combat });
  assert.ok(intensityFit(0.9, ctx([['night', 1.5]])) < -1);
  assert.equal(intensityFit(0.3, ctx([['night', 1.5]])), 0);
  assert.equal(intensityFit(0.6, ctx([['forest', 2]])), 0);
  assert.ok(intensityFit(0.9, ctx([['forest', 2]])) < 0);
  assert.equal(intensityFit(0.9, ctx([], true)), 0.9);
  assert.equal(intensityFit(null, ctx([])), 0);
});

test('the biome is the strongest place, plus night and weather', () => {
  const ctx = (tags) => ({ tags: new Map(tags) });
  assert.deepEqual(biomeOf(ctx([['forest', 2], ['swamp', 1], ['night', 1.5], ['rain', 1.5]])), { key: 'forest-night-rain', tags: ['forest', 'night', 'rain'] });
  assert.equal(biomeOf(ctx([['night', 1.5], ['combat', 4]])), null);
  assert.equal(biomeOf(ctx([['cave', 2], ['day', 0.5]])).key, 'cave');
});

test('sounds found through traits come before sounds found through the name', () => {
  // A "Mother Wolf" that is really a fey hag: its traits say hag, its name says wolf.
  const words = creatureWords([{ name: 'Mother Wolf', traits: ['hag', 'fey'] }]);
  assert.equal(words.get('hag').trait, true);
  assert.equal(words.get('wolf').trait, false);
  assert.equal([...words.keys()][0] !== 'wolf', true);
  const out = suggestCreatureEffects([sfx('Wolf Howl'), sfx('Hag Cackle')], words, { limit: 1 });
  assert.equal(out[0].name, 'Hag Cackle');
});

test('a narrow trait beats a broad one, and notes and colours in names are ignored', () => {
  const words = creatureWords([{ name: 'Shadow', traits: ['incorporeal', 'undead'] }]);
  assert.ok(words.get('ghost').weight > words.get('zombie').weight);
  const out = suggestCreatureEffects([sfx('Zombie Growl'), sfx('Ghost Moan')], words, { limit: 1 });
  assert.equal(out[0].name, 'Ghost Moan');
  assert.ok(!creatureWords([{ name: 'Ezren (Level 5)', traits: ['human', 'humanoid'] }]).has('level'));
  assert.ok(!creatureWords([{ name: 'Black Tear Cutthroat', traits: ['human'] }]).has('black'));
  assert.ok(!creatureWords([{ name: 'Jamandi', traits: ['elf', 'humanoid'] }]).has('elf'));
});

test('an item named with a trait word wins over its name word', () => {
  const words = creatureWords([{ name: 'Bog Mummy', traits: ['mummy', 'undead'] }]);
  const out = suggestCreatureEffects([sfx('Bog Mummy Moan')], words);
  assert.equal(out[0].creature, 'mummy');
});

test('"giant" never matches an item where it is a size', () => {
  const words = creatureWords([{ name: 'Frost Giant', traits: ['giant', 'cold'] }]);
  const out = suggestCreatureEffects([sfx('Giant Owl Screech'), sfx('Ogre Growl')], words, { limit: 3 });
  assert.deepEqual(out.map((o) => o.name), ['Ogre Growl']);
});

test('sounds without a file (MGS effects) suggest by their id, kept apart from files of the same name', () => {
  const words = creatureWords([{ name: 'Wolf', traits: ['animal'] }]);
  const mgs = { kind: 'sfx', name: 'Wolf Howl', uuid: 'mgs:sfx:wolf-howl', source: 'mgs', path: null, tags: [] };
  const found = suggestCreatureEffects([mgs, sfx('Wolf Howl')], words, { limit: 5 });
  const fromMgs = found.find((f) => f.source === 'mgs');
  assert.ok(fromMgs, 'MGS effect suggested');
  assert.deepEqual(fromMgs.srcs, ['mgs:sfx:wolf-howl']);
  assert.ok(found.some((f) => f.source === 'playlist'), 'file kept too');
});

test('a trait the name repeats leads the other traits', () => {
  const words = creatureWords([{ name: 'Kobold Warrior', traits: ['dragon', 'humanoid', 'kobold'] }]);
  assert.ok(words.get('kobold').weight > words.get('dragon').weight);
});

test("a creature's own name beats the noises it's known for", () => {
  const words = creatureWords([{ name: 'Wolf', traits: ['animal'] }]);
  const found = suggestCreatureEffects([sfx('Lemur Howl'), sfx('Wolf Howl')], words, { limit: 2 });
  assert.equal(found[0].name, 'Wolf Howl');
});

test('crawlers get no flying-insect sounds; flyers keep them', () => {
  const items = [sfx('Insect Fly Close Range Buzz'), syr('Insect Flyby', 'Swarms'), sfx('Centipede Skitter'), sfx('Wasp Buzz')];
  const crawler = suggestCreatureEffects(items, creatureWords([{ name: 'Giant Centipede', traits: ['animal'] }]), { limit: 4 });
  assert.deepEqual(crawler.map((s) => s.name), ['Centipede Skitter']);
  const wasp = suggestCreatureEffects(items, creatureWords([{ name: 'Giant Wasp', traits: ['animal'] }]), { limit: 4 });
  assert.ok(wasp.some((s) => s.name === 'Wasp Buzz'));
});

test('a sound naming another creature is not for this one', () => {
  const items = [syr('Undead Dragon Roar', 'Dragons'), sfx('Undead Moan'), sfx('Dragon Roar')];
  const shadow = suggestCreatureEffects(items, creatureWords([{ name: 'Shadow', traits: ['undead', 'incorporeal', 'shadow'] }]), { limit: 4 });
  assert.deepEqual(shadow.map((s) => s.name), ['Undead Moan']);
  const dracolich = suggestCreatureEffects(items, creatureWords([{ name: 'Dracolich', traits: ['undead', 'dragon'] }]), { limit: 4 });
  assert.ok(dracolich.some((s) => s.name === 'Undead Dragon Roar'));
});

test("a family link brings general sounds, not another member's voice", () => {
  const items = [sfx('Vampire Taunt'), sfx('Mummy Growl'), sfx('Undead Moan'), sfx('Wolf Howl')];
  const mummy = suggestCreatureEffects(items, creatureWords([{ name: 'Bog Mummy', traits: ['undead', 'mummy'] }]), { limit: 4 });
  assert.deepEqual(mummy.map((s) => s.name).sort(), ['Mummy Growl', 'Undead Moan']);
  // A tight link still counts: a worg howls like a wolf.
  const worg = suggestCreatureEffects(items, creatureWords([{ name: 'Worg', traits: ['beast'] }]), { limit: 4 });
  assert.ok(worg.some((s) => s.name === 'Wolf Howl'));
});

test('a song filed as an effect is no creature sound, whatever its title says', () => {
  const words = creatureWords([{ name: 'Leng Envoy', traits: ['fey'] }]);
  const names = (items) => suggestCreatureEffects(items, words, { fight: true }).map((s) => s.name);
  assert.deepEqual(names([sfx('Fey Dreams', { duration: 150 })]), []);
  assert.deepEqual(names([sfx('Fey Laugh', { duration: 4 })]), ['Fey Laugh']);
  assert.deepEqual(names([sfx('Fey Laugh', { duration: null })]), ['Fey Laugh'], 'not listened to yet: stays in');
});

test('a hydra sounds like its dragon kin, from every source, but beats no wings', () => {
  const sfx = (name, source, playlistName = '') => ({ name, kind: 'sfx', tags: [], source, playlistName, path: source === 'syrinscape' ? null : `${name}.ogg`, uuid: `${source}:${name}` });
  const items = [
    sfx('Hydra roar', 'syrinscape'),
    sfx('Dragon growl', 'syrinscape'),
    sfx('Dragon Roar', 'folder'),
    sfx('Dragon wings flapping', 'folder'),
    sfx('Zombie Dragon Roar', 'folder'),
    sfx('Gorilla Roar', 'folder'),
  ];
  const creature = { name: 'Hydra', traits: ['beast'] };
  // The empty link an older version saved doesn't get in the way.
  const names = suggestCreatureEffects(items, creatureWords([creature], mergeKin({ hydra: ['hydra'] })), { limit: 6 }).map((s) => s.name);
  assert.deepEqual(names, ['Hydra Roar', 'Dragon Roar', 'Dragon Growl']);
  const dragon = creatureWords([{ name: 'Red Dragon', traits: ['dragon'] }]);
  const wings = items.filter((i) => i.name.includes('wings'));
  assert.equal(suggestCreatureEffects(wings, dragon).length, 1);
  assert.equal(suggestCreatureEffects(wings, creatureWords([creature])).length, 0);
  assert.deepEqual(mergeKin({ wolf: ['wolf'] }).wolf, ['wolf'], "a GM's shorter list still counts");
});
