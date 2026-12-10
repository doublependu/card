// The robots at the blackjack table: each plays basic strategy for the rules in play (strategy.js), with a habit of its own, so the
// table feels like people. Their play changes only which cards come to you, never your odds, so there's no difficulty: the Settings say
// how many robots sit down (0-4).
//   Rivet      by the book
//   Sprocket   never doubles a soft hand (stands or hits instead)
//   Dial-Up    takes insurance every time
//   Gasket     hits every 12, whatever the dealer shows
//   Widget     never splits 10s, and won't double anything but 10 or 11
//   Volt       splits 10s against a 5 or a 6
// Pip (the coach) plays the chart exactly, and says why.

import { legalFromView } from './view.js';
import { basicPlay } from '../rules/strategy.js';
import { valueOf, total } from '../rules/blackjack.js';
import { whyPlay } from '../explain.js';

export { legalFromView };

export function decide(v, { persona = null } = {}) {
  const moves = legalFromView(v);
  if (!moves.length) return null;
  const id = persona?.id ?? 'rivet';
  if (v.phase === 'insurance') {
    const take = id === 'dialup';
    return { ...moves.find((m) => m.take === take), reason: take ? 'Dial-Up always takes insurance.' : 'Insurance loses in the long run: decline it.' };
  }
  const hand = v.spots[v.seat].hands[v.hand];
  const up = valueOf(v.dealer[0]);
  const allowed = moves.map((m) => m.type);
  let { play } = basicPlay(v.options, hand.cards, up, allowed);
  const { total: t, soft } = total(hand.cards);
  if (id === 'sprocket' && play === 'double' && soft) play = t >= 18 ? 'stand' : 'hit';
  if (id === 'gasket' && !soft && t === 12) play = 'hit';
  if (id === 'widget' && play === 'double' && !(t === 10 || t === 11)) play = soft && t >= 18 ? 'stand' : 'hit';
  if (id === 'volt' && allowed.includes('split') && hand.cards.length === 2 && valueOf(hand.cards[0]) === 10 && valueOf(hand.cards[1]) === 10 && (up === 5 || up === 6)) play = 'split';
  const move = moves.find((m) => m.type === play) ?? moves[0];
  return { ...move, reason: whyPlay(v.options, hand.cards, up, move.type) };
}
