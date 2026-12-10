// The play policies: they see only what a player sees, make only legal moves, and end every game (a win, or giving up).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create } from '../src/rules/spider.js';
import { POLICIES, seenOf } from '../tools/policies.mjs';
import { playOut } from '../tools/sim.mjs';

test('seenOf hides the face-down cards and the stock', () => {
  const s = create({ suits: 2 }, null, { seed: 3 });
  const p = seenOf(s);
  p.tab.forEach((c, i) => c.forEach((x, k) => assert.equal(x === null, k < s.down[i])));
  assert.equal(p.stock, 50);
});

test('Solid and Novice play legal moves and end every game; Solid wins some one-suit deals', () => {
  let solid = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = create({ suits: 1 }, null, { seed });
    const a = playOut(s, POLICIES.solid);
    const b = playOut(s, POLICIES.novice);
    assert.ok(!a.stuck && !b.stuck, `deal ${seed}`);
    if (a.won) solid++;
  }
  assert.ok(solid >= 2, `Solid won ${solid} of 6`);
});
