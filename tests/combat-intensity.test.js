import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEscalation, readStage, stageMusic } from '../scripts/combat-intensity.js';

const foe = (level, hp, maxHp = hp, extra = {}) => ({ level, hp, maxHp, ...extra });

test('a fight starts as a fight, heated by its threat', () => {
  const s = readStage({ threat: 'severe', partyLevel: 5, foes: [foe(5, 60), foe(4, 50)] });
  assert.equal(s.stage, 'fight');
  assert.equal(s.heat, 3);
  assert.equal(readStage({}).stage, 'fight');
});

test('a foe two levels above the party makes it a boss fight', () => {
  assert.equal(readStage({ partyLevel: 5, foes: [foe(7, 120), foe(3, 20)] }).stage, 'boss');
  assert.equal(readStage({ partyLevel: 5, foes: [foe(6, 90)] }).stage, 'fight');
  // A defeated boss no longer counts.
  assert.equal(readStage({ partyLevel: 5, foes: [foe(7, 0, 120), foe(5, 60)] }).stage, 'fight');
  // Marked by hand (for systems without levels).
  assert.equal(readStage({ foes: [foe(1, 10, 10, { boss: true })] }).stage, 'boss');
});

test('the fight turns when foes are down to a quarter of their hit points', () => {
  const foes = [foe(5, 10, 60), foe(5, 0, 60, { defeated: true }), foe(5, 15, 60)];
  assert.equal(readStage({ partyLevel: 5, foes }).stage, 'turning');
  assert.equal(readStage({ partyLevel: 5, foes: [foe(5, 40, 60), foe(5, 40, 60)] }).stage, 'fight');
  // A lone foe on its last hit points turns the fight; a fight that is over doesn't.
  assert.equal(readStage({ foes: [foe(-1, 1, 8)] }).stage, 'turning');
  assert.equal(readStage({ foes: [foe(5, 30, 60)] }).stage, 'fight');
  assert.equal(readStage({ foes: [foe(5, 0, 60), foe(5, 0, 60)] }).stage, 'fight');
});

test('music only moves forward', () => {
  assert.ok(isEscalation('fight', 'boss'));
  assert.ok(isEscalation('boss', 'turning'));
  assert.ok(!isEscalation('turning', 'boss'));
  assert.ok(!isEscalation('fight', 'fight'));
});

test('each stage listens for its own music', () => {
  const tracks = {
    skirmish: { tags: ['combat'] },
    finale: { tags: ['combat', 'boss'] },
    anthem: { tags: ['heroic'] },
    tavern: { tags: ['tavern'] },
  };
  const allowed = (stage, heat) => Object.entries(tracks).filter(([, t]) => stageMusic(stage, heat).allow(t)).map(([n]) => n);
  assert.deepEqual(allowed('fight', 0), ['skirmish']);
  assert.deepEqual(allowed('fight', 4), ['skirmish', 'finale']);
  assert.deepEqual(allowed('boss', 2), ['skirmish', 'finale']);
  assert.deepEqual(allowed('turning', 2), ['anthem']);
  assert.equal(new Map(stageMusic('boss').weights).get('boss'), 5);
});
