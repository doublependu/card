// Tools every game's robots share. Pure: run in Node and in the worker.
//   pick(options, score, { mistakes, rng })   the best-scoring option, or with chance `mistakes` the second best (human-looking slips)
//   decompose(hand, plays, opts)              the fewest plays a hand can be cleared in (climbing games, Group)
//   unseen(all, seen)                         the cards a seat hasn't seen
//   determinize(unseen, counts, rng, fits)    a random deal of the unseen cards to the other seats, consistent with what's known
//   rngFrom(seed)                             a small seeded generator for decisions

import { seededRng, randomInt } from '../rules/deck.js';
import { without } from '../rules/combos.js';

export const rngFrom = (seed) => seededRng(seed ?? `${Date.now()}-${Math.random()}`);

/** The option with the highest score; with probability `mistakes`, the second best instead (if there is one) */
export function pick(options, score, { mistakes = 0, rng = null } = {}) {
  if (!options.length) return null;
  const scored = options.map((o) => ({ o, s: score(o) })).sort((a, b) => b.s - a.s);
  if (scored.length > 1 && mistakes > 0 && rng && (rng() / 4294967296) < mistakes) return scored[1].o;
  return scored[0].o;
}

/**
 * The fewest plays `hand` can be cleared in. `plays(hand)` lists candidate plays (arrays of cards) from a hand, best-first; the search
 * tries them depth-first, keeping the best split found within `budget` nodes. Returns { plays: [cards], count }.
 * `cost(play)` can weigh plays (a lone low single costs more than a high one); the default counts plays.
 */
export function decompose(hand, plays, { budget = 4000, cost = () => 1, key = (h) => h.slice().sort((a, b) => a - b).join(','), memo = new Map() } = {}) {
  // memo: pass one Map to share the work between calls on related hands (a robot re-planning each candidate move)
  let nodes = 0;
  function best(h) {
    if (!h.length) return { plays: [], count: 0 };
    const k = key(h);
    if (memo.has(k)) return memo.get(k);
    let result = null;
    // Always split off something containing the lowest card, which bounds the branching
    const low = h.reduce((a, b) => (a < b ? a : b));
    const options = plays(h).filter((p) => p.includes(low));
    for (const p of options) {
      if (nodes++ > budget) break;
      const rest = best(without(h, p));
      const total = rest.count + cost(p);
      if (!result || total < result.count) result = { plays: [p, ...rest.plays], count: total };
    }
    if (!result) result = { plays: h.map((c) => [c]), count: h.reduce((a, c) => a + cost([c]), 0) };
    memo.set(k, result);
    return result;
  }
  return best(hand.slice());
}

/** The cards in `all` that aren't in `seen` (counting duplicates, for two-deck games) */
export const unseen = (all, seen) => without(all, seen);

/**
 * Deals `cards` at random into hands of the given sizes (`counts`: { seat: n }), so that `fits(seat, card)` holds for every card (a void
 * shown by not following suit, for instance). Tries a few times, then deals ignoring `fits` rather than fail. Returns { seat: cards }.
 */
export function determinize(cards, counts, rng, fits = () => true, tries = 20) {
  const seats = Object.keys(counts).map(Number);
  for (let t = 0; t < tries; t++) {
    const pool = cards.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = randomInt(rng, i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const out = Object.fromEntries(seats.map((s) => [s, []]));
    // The most constrained seats first
    const order = seats.slice().sort((a, b) => counts[a] - counts[b]);
    let ok = true;
    for (const s of order) {
      for (let k = 0; k < counts[s]; k++) {
        const i = pool.findIndex((c) => fits(s, c));
        if (i < 0) { ok = false; break; }
        out[s].push(pool.splice(i, 1)[0]);
      }
      if (!ok) break;
    }
    if (ok) return out;
  }
  const pool = cards.slice();
  const out = {};
  for (const s of seats) out[s] = pool.splice(0, counts[s]);
  return out;
}
