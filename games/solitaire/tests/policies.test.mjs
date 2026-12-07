// The script players: they see only what a player sees, only make legal moves, and every game ends (won, or given up).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, legal } from '../src/rules/klondike.js';
import { POLICIES, GIVE_UP, seenOf, seenFromHook } from '../tools/policies.mjs';
import { playOut } from '../tools/sim.mjs';
import { explainGame } from '../src/explain.js';

test('what the policies see: no face-down card, no stock card', () => {
  const s = create({}, null, { seed: 3 });
  const p = seenOf(s);
  p.tab.forEach((col, i) => col.forEach((c, k) => assert.equal(c === null, k < s.down[i])));
  assert.ok(p.stock.every((c) => c === null));
  assert.equal(p.stock.length, 24);
});

test('the hook view rebuilds the same position the policies see', () => {
  const s = create({}, null, { seed: 4 });
  const g = {
    draw: 1, passes: 0, pass: 1, won: false, wasteCount: 0, waste: [], stock: { count: 24 },
    cols: s.tab.map((col, i) => ({ down: s.down[i], cards: col.slice(s.down[i]).map((c) => ({ c })) })),
    found: s.found.map((f) => ({ top: null, count: 0 }))
  };
  const a = seenFromHook(g), b = seenOf(s);
  assert.deepEqual(a.tab, b.tab);
  assert.deepEqual(a.down, b.down);
  assert.equal(a.stock.length, b.stock.length);
});

test('Novice and Solid only make legal moves, and every game ends', () => {
  for (const name of ['novice', 'solid']) {
    for (let seed = 9000; seed < 9012; seed++) {
      const s0 = create({ draw: seed % 2 ? 3 : 1, passes: [0, 3, 1][seed % 3] }, null, { seed });
      const p = POLICIES[name](seenOf(s0), {});
      if (p !== GIVE_UP) assert.ok(legal(s0).some((m) => m.type === p.type && (m.src ?? null) === (p.src ?? null) && (m.dst ?? null) === (p.dst ?? null)));
      const r = playOut(s0, POLICIES[name]);
      assert.ok(!r.stuck, `${name} stuck on ${seed}`);
    }
  }
});

test('Why? explains the score, and what blocked a lost game', () => {
  const s = create({}, null, { seed: 5 });
  s.points = 35;
  s.tally = { wasteToTab: 1, wasteToFound: 1, tabToFound: 1, turn: 2, foundToTab: 0, recycle: 0 };
  const lost = explainGame({ state: s, seconds: 75, won: false, winnable: true });
  assert.ok(lost.some((l) => /Points: 1 card from the waste to the foundations \(\+10\)/.test(l)));
  assert.ok(lost.some((l) => /1:15/.test(l)));
  assert.ok(lost.some((l) => /could be won/.test(l)));
  const won = explainGame({ state: { ...s, won: true }, seconds: 100, won: true });
  assert.ok(won.some((l) => /7000/.test(l)));
});
