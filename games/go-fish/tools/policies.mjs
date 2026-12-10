// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots, so a robot weakness can't hide.
import { rankOf } from '@card/shared/cards/ids.js';
import { decide, legalFromView } from '../src/bots/decide.js';
import { DIFFICULTIES, COACH } from '@card/shared/bots/robots.js';
import { seededRng, randomInt } from '@card/shared/rules/deck.js';

export const POLICIES = {
  /** A beginner: any rank it holds, from any player, remembering nothing */
  novice(v) {
    const moves = legalFromView(v);
    const rng = seededRng(`novice-${v.log.length}-${v.hand.join(',')}`);
    return moves[randomInt(rng, moves.length)];
  },
  /**
   * Remembers the asks: a rank someone asked for (and still holds, as far as the asks go) is asked of them; otherwise the rank it holds
   * most of, from the player holding the most cards
   */
  solid(v) {
    const moves = legalFromView(v);
    if (moves[0]?.type !== 'ask') return moves[0];
    const mine = (r) => v.hand.filter((c) => rankOf(c) === r).length;
    const holds = new Map();
    for (const e of v.log) {
      if (e.type !== 'ask') continue;
      if (e.got) { holds.delete(`${e.target}:${e.rank}`); holds.set(`${e.seat}:${e.rank}`, true); }
      else holds.set(`${e.seat}:${e.rank}`, true);
    }
    for (const b of v.books) for (const r of b) for (let p = 0; p < v.n; p++) holds.delete(`${p}:${r}`);
    const known = moves.filter((m) => holds.has(`${m.target}:${m.rank}`)).sort((a, b) => mine(b.rank) - mine(a.rank));
    if (known.length) return known[0];
    return moves.slice().sort((a, b) => mine(b.rank) - mine(a.rank) || v.counts[b.target] - v.counts[a.target])[0];
  },
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: DIFFICULTIES.hard, persona: COACH, seed: `learn-${v.log.length}` });
  }
};
