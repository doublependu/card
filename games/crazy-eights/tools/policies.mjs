// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots, so a robot weakness can't hide.
import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { decide, legalFromView } from '../src/bots/decide.js';
import { cardPoints, EIGHT } from '../src/rules/eights.js';
import { DIFFICULTIES, COACH } from '@card/shared/bots/robots.js';

export const POLICIES = {
  /** The first legal move */
  novice(v) {
    const moves = legalFromView(v);
    return moves.find((m) => m.type === 'play') ?? moves[0];
  },
  /** Plays a plain card from its longest suit (highest points first), an 8 only when stuck, naming its longest suit */
  solid(v) {
    const moves = legalFromView(v);
    const plays = moves.filter((m) => m.type === 'play');
    const longest = (exclude) => {
      const counts = [0, 1, 2, 3].map((s) => v.hand.filter((c) => c !== exclude && rankOf(c) !== EIGHT && suitOf(c) === s).length);
      return counts.indexOf(Math.max(...counts));
    };
    const plain = plays.filter((m) => rankOf(m.card) !== EIGHT);
    if (plain.length) {
      const count = (s) => v.hand.filter((c) => suitOf(c) === s && rankOf(c) !== EIGHT).length;
      plain.sort((a, b) => count(suitOf(b.card)) - count(suitOf(a.card)) || cardPoints(b.card) - cardPoints(a.card));
      return plain[0];
    }
    const eight = plays.find((m) => rankOf(m.card) === EIGHT && m.suit === longest(m.card));
    if (eight) return eight;
    return moves.find((m) => m.type === 'draw') ?? moves.find((m) => m.type === 'pass') ?? moves[0];
  },
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: { ...DIFFICULTIES.hard, search: 60 }, persona: COACH, seed: `learn-${v.log.length}` });
  }
};
