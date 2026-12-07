// npm run sim: thousands of moves headless, on random deals (any deal, winnable or not). Three players stand in for the difficulties
// Solitaire doesn't have: the solver (Hard), Solid (Normal) and Novice (Easy). Checks that no game gets stuck (each is won, or given up
// when a turn through the stock brings nothing new, within a move limit), that every win the solver reports replays to a win through the
// rules, and that solver > Solid > Novice.
//   DEALS=300 BUDGET=60000 npm run sim
import { create, apply } from '../src/rules/klondike.js';
import { solve } from '../src/bots/solver.js';
import { BAKED_COUNT } from '../src/bots/deals.js';
import { POLICIES, GIVE_UP, seenOf } from './policies.mjs';

const DEALS = Number(process.env.DEALS ?? 200);
const BUDGET = Number(process.env.BUDGET ?? 60000);
const LIMIT = 3000;

/** Plays a deal with a policy: { won, moves, stuck } */
export function playOut(state, policy) {
  let s = state;
  const mem = {};
  for (let n = 0; n < LIMIT; n++) {
    if (s.won) return { won: true, moves: n, stuck: false };
    const m = policy(seenOf(s), mem);
    if (m === GIVE_UP || m.type === 'giveup') return { won: false, moves: n, stuck: false };
    const r = apply(s, m);
    if (r.error) throw new Error(`illegal move ${JSON.stringify(m)}: ${r.error}`);
    s = r.state;
  }
  return { won: s.won, moves: LIMIT, stuck: !s.won };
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const started = Date.now();
  let stuck = 0, bad = 0, failed = false;
  for (const draw of [1, 3]) {
    const wins = { solver: 0, solid: 0, novice: 0 };
    let moves = 0, games = 0;
    for (let k = 0; k < DEALS; k++) {
      const seed = BAKED_COUNT + 1000 + k;
      const s0 = create({ draw, passes: 0 }, null, { seed });
      for (const name of ['solid', 'novice']) {
        const r = playOut(s0, POLICIES[name]);
        if (r.stuck) { stuck++; console.log(`stuck: ${name}, draw ${draw}, deal ${seed}`); }
        if (r.won) wins[name]++;
        moves += r.moves;
        games++;
      }
      const sol = solve(s0, { budget: BUDGET });
      if (sol.won) {
        if (replays(s0, sol.moves)) wins.solver++;
        else { bad++; console.log(`solver win doesn't replay: draw ${draw}, deal ${seed}`); }
      }
    }
    const pct = (n) => `${((100 * n) / DEALS).toFixed(1)}%`;
    console.log(`draw ${draw}, ${DEALS} random deals: solver won ${pct(wins.solver)} (budget ${BUDGET}), Solid ${pct(wins.solid)}, Novice ${pct(wins.novice)}; ${(moves / games).toFixed(0)} moves a game`);
    if (!(wins.solver > wins.solid && wins.solid > wins.novice)) { failed = true; console.log(`PROBLEM: draw ${draw} out of order`); }
  }
  const secs = (Date.now() - started) / 1000;
  const ok = !failed && stuck === 0 && bad === 0;
  console.log(`${secs.toFixed(1)} s. ${ok ? 'ok: no stuck games, every solver win replays, solver > Solid > Novice' : `PROBLEM: ${stuck} stuck, ${bad} bad solver wins${failed ? ', strengths out of order' : ''}`}`);
  if (!ok) process.exitCode = 1;
}
