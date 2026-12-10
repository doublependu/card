// npm run sim: many games headless, on random deals. Three players stand in for the difficulties Spider doesn't have: the solver (Hard),
// Solid (Normal) and Novice (Easy). Checks that no game gets stuck (each is won, or given up when nothing helps, within a move limit),
// that every win the solver reports replays to a win through the rules, and that solver ≥ Solid ≥ Novice.
//   DEALS=200 BUDGET=100000 SUITS=1 npm run sim
import { create, apply } from '../src/rules/spider.js';
import { solve } from '../src/bots/solver.js';
import { BAKED_COUNT } from '../src/bots/deals.js';
import { POLICIES, GIVE_UP, seenOf } from './policies.mjs';

const DEALS = Number(process.env.DEALS ?? 120);
const BUDGET = Number(process.env.BUDGET ?? 100000);
const LIMIT = 2500;

/** Plays a deal with a policy: { won, moves, stuck, runs } */
export function playOut(state, policy) {
  let s = state;
  const mem = {};
  for (let n = 0; n < LIMIT; n++) {
    if (s.won) return { won: true, moves: n, stuck: false, runs: 8 };
    const m = policy(seenOf(s), mem);
    if (m === GIVE_UP || m.type === 'giveup') return { won: false, moves: n, stuck: false, runs: s.found.length };
    const r = apply(s, m);
    if (r.error) throw new Error(`illegal move ${JSON.stringify(m)}: ${r.error}`);
    s = r.state;
  }
  return { won: s.won, moves: LIMIT, stuck: !s.won, runs: s.found.length };
}

/** Replays the solver's moves through the rules: true if they win */
export function replays(state, moves) {
  let s = state;
  for (const m of moves) {
    const r = apply(s, m);
    if (r.error) return false;
    s = r.state;
  }
  return s.won;
}

if (process.argv[1]?.endsWith('sim.mjs')) {
  const modes = process.env.SUITS ? [Number(process.env.SUITS)] : [1, 2];
  let ok = true;
  for (const suits of modes) {
    const tally = { solver: 0, solid: 0, novice: 0, budget: 0, stuck: 0, runs: { solid: 0, novice: 0 } };
    const started = Date.now();
    for (let d = 0; d < DEALS; d++) {
      // Random deals, past the baked lists: any deal, winnable or not
      const seed = BAKED_COUNT + 1 + d * 7919;
      const s = create({ suits }, null, { seed });
      const sol = solve(s, { budget: BUDGET });
      if (sol.won) {
        if (!replays(s, sol.moves)) { ok = false; console.log(`deal ${seed}: the solver's win doesn't replay`); }
        tally.solver++;
      } else if (sol.exhausted) tally.budget++;
      for (const name of ['solid', 'novice']) {
        const r = playOut(s, POLICIES[name]);
        if (r.stuck) { tally.stuck++; ok = false; console.log(`deal ${seed}: ${name} went on past ${LIMIT} moves`); }
        if (r.won) tally[name]++;
        tally.runs[name] += r.runs;
      }
    }
    const pct = (n) => `${((100 * n) / DEALS).toFixed(0)}%`;
    console.log(`${suits} suit${suits > 1 ? 's' : ''}, ${DEALS} random deals: solver ${pct(tally.solver)} (${tally.budget} ran out of budget), Solid ${pct(tally.solid)} (${(tally.runs.solid / DEALS).toFixed(1)} runs a game), Novice ${pct(tally.novice)} (${(tally.runs.novice / DEALS).toFixed(1)} runs), ${((Date.now() - started) / DEALS).toFixed(0)} ms a deal`);
    if (!(tally.solver >= tally.solid && tally.solid >= tally.novice)) { ok = false; console.log('  not solver ≥ Solid ≥ Novice'); }
  }
  console.log(ok ? 'ok' : 'PROBLEMS');
  process.exit(ok ? 0 : 1);
}
