// Hints: the solver's way to a win from here, and when it finds none within its budget, a heuristic move with its reason. Runs in the
// game's worker (decide), or on the page in the single file. The game keeps the whole plan, so the next hints along it cost nothing.
import { solve } from './solver.js';
import { apply, stuck } from '../rules/klondike.js';
import { heuristic, hintText, stateKey } from '../heuristic.js';

/**
 * The worker's answer for a state: { plan: [moves to a win] | null, move, reason, won (the solver found a win), stuck }.
 * ctx: { budget }.
 */
export function decide(state, { budget = 150000 } = {}) {
  const r = solve(state, { budget });
  if (r.won && r.moves.length) {
    return { plan: r.moves, move: r.moves[0], won: true, nodes: r.nodes, reason: winReason(state, r.moves) };
  }
  const h = heuristic(state);
  return { plan: null, move: h?.move ?? null, won: false, exhausted: r.exhausted, nodes: r.nodes, reason: h?.reason ?? null, stuck: !h || stuck(state) };
}

function winReason(s, moves) {
  const plays = moves.filter((m) => m.type === 'move').length;
  return `I can see a way to win from here, ${plays} card moves away.`;
}


/** Plays a plan forward from a state: the keys of the states along it, so a later hint can pick it up where the player is */
export function planSteps(state, plan) {
  const steps = new Map();
  let s = state;
  for (const m of plan) {
    steps.set(stateKey(s), m);
    const r = apply(s, m);
    if (r.error) break;
    s = r.state;
  }
  return steps;
}

export { heuristic, hintText, stateKey };
