// Why? after a hand: who went out, with what, and how the score came out.
import { cardText } from '@card/shared/cards/ids.js';
import { cardPoints, handPoints } from './rules/eights.js';

export function explainHand(state, names) {
  const w = state.winner;
  const last = state.log.filter((e) => e.type === 'play' && e.seat === w).pop();
  const lines = [];
  if (last) lines.push(`${names[w]} went out with ${cardText(last.card)}.`);
  for (let s = 0; s < state.n; s++) {
    if (s === w) continue;
    const hand = state.hands[s];
    const parts = hand.map((c) => `${cardText(c)} ${cardPoints(c)}`).join(', ');
    lines.push(`${names[s]} had ${hand.length} card${hand.length === 1 ? '' : 's'} left: ${parts || 'none'} = ${handPoints(hand)}.`);
  }
  lines.push('Cards left count 50 for an 8, 10 for a court card, face value for the rest (ace 1). The winner scores them all.');
  const eights = state.hands.flat().filter((c) => c % 54 >> 2 === 6);
  if (eights.length) lines.push('An 8 left in your hand costs 50: play it before someone goes out if you can.');
  return lines;
}
