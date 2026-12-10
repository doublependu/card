// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface.
//   novice   "never bust": stands on any hard 12 or more, hits soft hands to 18, never doubles, splits or takes insurance
//   solid    basic strategy for the rules (the chart), no insurance
//   learner  follows Pip's hints: the same chart
import { legalFromView } from '../src/bots/view.js';
import { basicPlay } from '../src/rules/strategy.js';
import { total, valueOf } from '../src/rules/blackjack.js';

const pick = (moves, type) => moves.find((m) => m.type === type) ?? moves.find((m) => m.type === 'stand') ?? moves[0];

export const POLICIES = {
  novice(v) {
    const moves = legalFromView(v);
    if (v.phase === 'insurance') return moves.find((m) => !m.take);
    const { total: t, soft } = total(v.spots[v.seat].hands[v.hand].cards);
    return pick(moves, (soft ? t < 18 : t < 12) ? 'hit' : 'stand');
  },
  solid(v) {
    const moves = legalFromView(v);
    if (v.phase === 'insurance') return moves.find((m) => !m.take);
    const h = v.spots[v.seat].hands[v.hand];
    return pick(moves, basicPlay(v.options, h.cards, valueOf(v.dealer[0]), moves.map((m) => m.type)).play);
  },
  learner(v) {
    return POLICIES.solid(v);
  }
};
