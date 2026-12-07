// Why?: which play beat which and why, and how a hand's penalties came out. Pure: the result card, the lessons and the tests use it.
import { cardsText } from '@card/shared/cards/ids.js';
import { describe, penalty, rankKey, KIND_NAMES, TWO_KEY } from './rules/bigtwo.js';

const ORDER = 'Five-card hands rank straight, flush, full house, four of a kind plus a card, then straight flush.';

/** Why play `a` beats play `b` (both classify() results), in a sentence */
export function explainBeat(a, b) {
  if (!a || !b) return '';
  if (a.size !== b.size) return 'Only a play with the same number of cards can beat it.';
  // 'Pair of 9s, ♥ high beats pair of 8s, ♥ high': the second in lower case (a single, 'K♥', is the same either way)
  const A = describe(a), B = describe(b).replace(/^[A-Z][a-z]/, (x) => x.toLowerCase());
  if (a.type === 'single') {
    return a.rank !== b.rank ? `${A} beats ${B}: higher rank (2 is the highest, then A, K … down to 3).`
      : `${A} beats ${B}: the same rank, so the suit decides (♠ beats ♥ beats ♣ beats ♦).`;
  }
  if (a.type === 'pair') {
    return a.rank !== b.rank ? `${A} beats ${B}: pairs go by rank.` : `${A} beats ${B}: the same rank, so the higher card’s suit decides.`;
  }
  if (a.type === 'triple') return `${A} beats ${B}: triples go by rank.`;
  if (a.kind !== b.kind) return `A ${KIND_NAMES[a.kind]} beats any ${KIND_NAMES[b.kind]}. ${ORDER}`;
  switch (a.kind) {
    case 'straight':
    case 'straightflush':
      return a.seq !== b.seq ? `${A} beats ${B}: the higher top card (A-2-3-4-5 is the lowest, 10-J-Q-K-A the highest).`
        : `${A} beats ${B}: the same ranks, so the top card’s suit decides.`;
    case 'flush':
      return Math.floor(a.key / 13 ** 5) !== Math.floor(b.key / 13 ** 5) ? `${A} beats ${B}: flushes go by suit first (♠ ♥ ♣ ♦), then by the top card.`
        : `${A} beats ${B}: the same suit, so the higher top card decides.`;
    case 'fullhouse': return `${A} beats ${B}: full houses go by the rank of the three.`;
    case 'quads': return `${A} beats ${B}: four of a kind goes by the rank of the four.`;
    default: return `${A} beats ${B}.`;
  }
}

/** The penalty rule for n cards, in words: '7 cards × 1 = 7', '11 cards × 2 = 22' */
export function penaltyText(n) {
  if (!n) return 'none';
  const per = n <= 9 ? 1 : n <= 12 ? 2 : 3;
  return `${n} card${n === 1 ? '' : 's'} × ${per} = ${penalty(n)}`;
}

/** Why? after a hand: who went out, with what, and how each penalty came out */
export function explainHand(state, names) {
  const w = state.winner;
  const lines = [];
  const last = state.log.filter((e) => e.seat === w && e.cards).pop();
  if (last) lines.push(`${names[w]} went out with ${last.combo?.size > 1 ? describe(last.combo).replace(/^./, (x) => x.toLowerCase()) : cardsText(last.cards)}.`);
  for (let s = 0; s < state.n; s++) {
    if (s === w) continue;
    const hand = state.hands[s];
    lines.push(`${names[s]}: ${penaltyText(hand.length)}${hand.length ? ` (${cardsText(hand)})` : ''}.`);
  }
  lines.push('Penalties: 1 a card for 1-9 cards left, 2 a card for 10-12, and 3 a card for 13 or more. The lowest total wins the match.');
  const twos = [];
  for (let s = 0; s < state.n; s++) if (s !== w && state.hands[s].some((c) => rankKey(c) === TWO_KEY)) twos.push(names[s]);
  if (twos.length) lines.push(`${twos.join(' and ')} still held a 2. A 2 wins the lead back: saved too long, it’s just another card to pay for.`);
  const big = [];
  for (let s = 0; s < state.n; s++) if (s !== w && state.hands[s].length >= 10) big.push(names[s]);
  if (big.length) lines.push(`${big.join(' and ')} had ten or more cards, which doubles the penalty: shed cards early when you can.`);
  return lines;
}
