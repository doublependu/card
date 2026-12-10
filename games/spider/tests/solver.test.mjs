// The solver: its wins replay through the rules, it says when the budget ran out, and it finds the one move a set position needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, apply } from '../src/rules/spider.js';
import { solve } from '../src/bots/solver.js';
import { decide, planSteps, stateKey } from '../src/bots/hint.js';
import { heuristic } from '../src/heuristic.js';
import { position } from '../src/position.js';

const replays = (s, moves) => moves.reduce((x, m) => { const r = apply(x, m); assert.ok(!r.error, r.error); return r.state; }, s).won;

test('one-suit deals: wins that replay through the rules', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = create({ suits: 1 }, null, { seed });
    const r = solve(s, { budget: 100000 });
    assert.ok(r.won, `deal ${seed}`);
    assert.ok(replays(s, r.moves), `deal ${seed} replays`);
  }
});

test('a two-suit deal it wins, and a budget it runs out of', () => {
  const s = create({ suits: 2 }, null, { seed: 20 });
  const r = solve(s, { budget: 200000 });
  assert.ok(r.won);
  assert.ok(replays(s, r.moves));
  const tiny = solve(create({ suits: 4 }, null, { seed: 3 }), { budget: 50 });
  assert.ok(!tiny.won && tiny.exhausted);
});

test('the same position, the same answer (budgets count positions, not time)', () => {
  const s = create({ suits: 2 }, null, { seed: 7 });
  assert.deepEqual(solve(s, { budget: 3000 }), solve(s, { budget: 3000 }));
});

test('a hint: the plan from here, followed from position to position', () => {
  const s = create({ suits: 1 }, null, { seed: 4 });
  const d = decide(s, { budget: 100000 });
  assert.ok(d.won && d.plan.length);
  const steps = planSteps(s, d.plan);
  assert.deepEqual(steps.get(stateKey(s)), d.plan[0]);
  const next = apply(s, d.plan[0]).state;
  assert.deepEqual(steps.get(stateKey(next)), d.plan[1]);
});

test('the heuristic: finishing a run first, then a move in suit, with a reason', () => {
  const s = create({ suits: 2 }, null, { seed: 1 });
  position({ tab: [{ down: 2, up: 'Ks Qs Js 10s 9s 8s 7s 6s 5s 4s 3s 2s' }, { down: 2, up: 'As' }, { down: 2, up: '9h' }, { down: 2, up: '8h' }] }, 'h')(s);
  const h = heuristic(s);
  assert.equal(h.move.src, 't1');
  assert.equal(h.move.dst, 't0');
  assert.match(h.reason, /completes a run/);
  const t = create({ suits: 2 }, null, { seed: 1 });
  // Kings on the other columns: nothing else to do
  const kings = Array.from({ length: 7 }, (_, i) => ({ down: 2, up: i % 2 ? 'Ks' : 'Kh' }));
  position({ tab: [{ down: 2, up: '9s' }, { down: 2, up: '9h' }, { down: 2, up: '8h' }, ...kings] }, 'h2')(t);
  const h2 = heuristic(t);
  assert.equal(h2.move.dst, 't1');
});
