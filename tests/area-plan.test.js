import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AreaTracker, planArea } from '../scripts/area-plan.js';

test('the newest occupied area wins, and leaving falls back to the one before', () => {
  const t = new AreaTracker();
  assert.equal(t.target, null);
  t.enter('street', 'a', 'scape-street');
  t.enter('street', 'b', 'scape-street');
  assert.equal(t.target, 'scape-street');
  t.enter('tavern', 'a', 'scape-tavern');
  assert.equal(t.target, 'scape-tavern');
  t.exit('tavern', 'a');
  assert.equal(t.target, 'scape-street');
  // One of two tokens leaving keeps the area alive.
  t.exit('street', 'a');
  assert.equal(t.target, 'scape-street');
  t.exit('street', 'b');
  assert.equal(t.target, null);
  t.exit('nowhere', 'x');
  t.enter('street', 'a', 'scape-street');
  t.clear();
  assert.equal(t.target, null);
});

test('entering an area plays it and remembers what played before', () => {
  assert.deepEqual(planArea({ target: 'tavern', active: 'wilds', before: undefined, inCombat: false }), { play: 'tavern', before: 'wilds' });
  // Moving on to a second area keeps the first memory.
  assert.deepEqual(planArea({ target: 'street', active: 'tavern', before: 'wilds', inCombat: false }), { play: 'street', before: 'wilds' });
  // Already playing: just remember.
  assert.deepEqual(planArea({ target: 'tavern', active: 'tavern', before: undefined, inCombat: false }), { before: 'tavern' });
  assert.equal(planArea({ target: 'tavern', active: 'tavern', before: 'wilds', inCombat: false }), null);
});

test('leaving every area restores the sound from before, and fights wait', () => {
  assert.deepEqual(planArea({ target: null, active: 'tavern', before: 'wilds', inCombat: false }), { restore: 'wilds', before: undefined });
  assert.deepEqual(planArea({ target: null, active: 'tavern', before: null, inCombat: false }), { restore: null, before: undefined });
  assert.deepEqual(planArea({ target: null, active: 'wilds', before: 'wilds', inCombat: false }), { before: undefined });
  assert.equal(planArea({ target: null, active: 'x', before: undefined, inCombat: false }), null);
  assert.equal(planArea({ target: 'tavern', active: 'wilds', before: undefined, inCombat: true }), null);
});
