// The solver and the hints: wins that replay through the rules, the budget, pass limits, and the heuristic behind a hint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, apply, legal, cardOf } from '../src/rules/klondike.js';
import { solve } from '../src/bots/solver.js';
import { decide, planSteps, stateKey } from '../src/bots/hint.js';
import { heuristic, hintText } from '../src/heuristic.js';
import { winnable } from '../src/bots/deals.js';
import { parseCards } from '@card/shared/cards/ids.js';

const replay = (s, moves) => {
  for (const m of moves) {
    const r = apply(s, m);
    assert.ok(!r.error, `${r.error} ${JSON.stringify(m)}`);
    s = r.state;
  }
  return s;
};

test('the solver wins baked deals, and its moves replay to a win through the rules', () => {
  for (const draw of [1, 3]) {
    for (const seed of winnable(draw, 0).slice(0, 6)) {
      const s = create({ draw, passes: 0 }, null, { seed });
      const r = solve(s, { budget: 200000 });
      assert.ok(r.won, `draw ${draw} deal ${seed}`);
      assert.ok(replay(s, r.moves).won);
      assert.ok(r.nodes <= 200000 + 100);
    }
  }
});

test('a pass limit: a one-pass win uses no turn of the waste', () => {
  const seed = winnable(1, 1)[0];
  const s = create({ draw: 1, passes: 1 }, null, { seed });
  const r = solve(s, { budget: 200000 });
  assert.ok(r.won);
  assert.ok(!r.moves.some((m) => m.type === 'recycle'));
  assert.equal(r.passes, 1);
  assert.ok(replay(s, r.moves).won);
});

test('the budget holds: a tiny budget gives up without claiming the deal is lost', () => {
  const s = create({ draw: 1 }, null, { seed: 999999 });
  const r = solve(s, { budget: 50 });
  assert.ok(!r.won);
  assert.ok(!r.exhausted);
  assert.ok(r.nodes <= 200);
});

test('a dead position is searched out: exhausted, not won', () => {
  const s = create({ draw: 1 }, null, { seed: 1 });
  // Clubs, diamonds and spades are home; the hearts are split between two columns, each hiding the ace or the 2 under the other's run
  s.found = [0, 1, 3].map((suit) => Array.from({ length: 13 }, (_, k) => cardOf(k + 1, suit)));
  s.found.push([]);
  const H = (k) => cardOf(k, 2);
  s.tab = [[H(1), H(13), H(11), H(9), H(7), H(5), H(3)], [H(2), H(12), H(10), H(8), H(6), H(4)], [], [], [], [], []];
  s.down = [1, 1, 0, 0, 0, 0, 0];
  s.stock = []; s.waste = [];
  const r = solve(s, { budget: 100000 });
  assert.ok(!r.won);
  assert.ok(r.exhausted);
});

test('the hint: a plan to a win when the solver finds one, followed position by position', () => {
  const seed = winnable(1, 0)[3];
  const s = create({ draw: 1 }, null, { seed });
  const res = decide(s, { budget: 150000 });
  assert.ok(res.won && res.plan.length);
  assert.deepEqual(res.move, res.plan[0]);
  assert.match(res.reason, /way to win/);
  const steps = planSteps(s, res.plan);
  assert.deepEqual(steps.get(stateKey(s)), res.plan[0]);
  const next = apply(s, res.plan[0]).state;
  assert.deepEqual(steps.get(stateKey(next)), res.plan[1]);
});

test('the hint falls back to the heuristic, which only suggests legal moves, with a reason', () => {
  for (let seed = 7000; seed < 7040; seed++) {
    const s = create({ draw: seed % 2 ? 3 : 1 }, null, { seed });
    const h = heuristic(s);
    assert.ok(h && h.reason);
    const ok = legal(s).some((m) => m.type === h.move.type && (m.src ?? null) === (h.move.src ?? null) && (m.dst ?? null) === (h.move.dst ?? null));
    assert.ok(ok, JSON.stringify(h.move));
    assert.ok(hintText(s, h.move, h.reason).length > 10);
  }
  const res = decide(create({}, null, { seed: 7001 }), { budget: 10 });
  assert.equal(res.plan, null);
  assert.ok(res.move);
});

test('the heuristic prefers a safe card up, then turning a face-down card', () => {
  const s = create({ draw: 1 }, null, { seed: 1 });
  s.tab = [parseCards('Ac'), parseCards('5d 8s'), parseCards('9h'), [], [], [], []];
  s.down = [0, 1, 0, 0, 0, 0, 0];
  s.stock = []; s.waste = []; s.found = [[], [], [], []];
  let h = heuristic(s);
  assert.equal(h.move.dst[0], 'f');
  s.tab[0] = [];
  h = heuristic(s);
  assert.equal(h.move.src, 't1');
  assert.equal(h.move.dst, 't2');
  assert.match(h.reason, /face-down/);
});
