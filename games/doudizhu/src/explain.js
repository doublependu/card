// Why?: which play beats which and why, how the stake came out, and what decided a hand. Pure: the result card, the lessons and the tests
// use it.
import { cardsText } from '@card/shared/cards/ids.js';
import { describe, shapeWords, rankKey, sortCards, TWO, BLACK, RED } from './rules/doudizhu.js';

const lower = (s) => s.replace(/^[A-Z](?=[a-z ])/, (x) => x.toLowerCase());
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** Why play `a` beats play `b` (both classify() results), in a sentence; '' when it doesn't */
export function explainBeat(a, b) {
  if (!a || !b) return '';
  const A = describe(a), B = lower(describe(b));
  if (a.type === 'rocket') return `The rocket beats everything, even a bomb: nothing beats it.`;
  if (b.type === 'rocket') return 'Nothing beats the rocket.';
  if (a.type === 'bomb' && b.type === 'bomb') return a.rank > b.rank ? `${A} beats ${B}: bombs go by rank.` : '';
  if (a.type === 'bomb') return `${A} beats ${B}: a bomb beats any play that isn’t a higher bomb or the rocket.`;
  if (b.type === 'bomb') return '';
  if (a.type !== b.type || a.size !== b.size) return `Only ${shapeWords(b)}, a bomb or the rocket can beat ${B}.`;
  if (a.rank <= b.rank) return '';
  if (a.type === 'single') return `${A} beats ${B}: the red joker is highest, then the black joker, then 2, A, K … down to 3.`;
  if (a.type === 'pair') return `${A} beats ${B}: pairs go by rank, with 2s the highest.`;
  if (a.type === 'straight' || a.type === 'pairs') return `${A} beats ${B}: the same length, and a higher top.`;
  if (a.type.startsWith('plane')) return `${A} beats ${B}: airplanes go by their triples; what they carry doesn’t count.`;
  if (a.type.startsWith('four')) return `${A} beats ${B}: four with two goes by the four. (It isn’t a bomb: it beats only the same shape.)`;
  return `${A} beats ${B}: it goes by the three; what comes with them doesn’t count.`;
}

/** The stake in words: 'Bid 2 × 2 (a bomb) × 2 (the spring) = 8', or 'Stake 2 (the bid)' */
export function stakeText(state) {
  const parts = [`Bid ${state.bid}`];
  if (state.bombs) {
    // The log says which were bombs and which the rocket (a lesson's hand may start with bombs already counted)
    const rocket = (state.log ?? []).some((e) => e.combo?.type === 'rocket');
    const bombs = state.bombs - (rocket ? 1 : 0);
    const words = [bombs === 1 ? 'a bomb' : bombs > 1 ? `${bombs} bombs` : '', rocket ? 'the rocket' : ''].filter(Boolean).join(' and ');
    parts.push(`× ${2 ** state.bombs} (${words})`);
  }
  if (state.spring) parts.push('× 2 (the spring)');
  if (state.antiSpring) parts.push('× 2 (the anti-spring)');
  const stake = state.stake ?? state.bid * 2 ** state.bombs * (state.spring || state.antiSpring ? 2 : 1);
  return parts.length > 1 ? `${parts.join(' ')} = ${stake}` : `Stake ${stake} (the bid)`;
}

/** The control cards (2s and jokers) in some cards, in words: 'the red joker and two 2s', or '' */
export function controlWords(cards) {
  const n2 = cards.filter((c) => rankKey(c) === TWO).length;
  const parts = [];
  if (cards.some((c) => rankKey(c) === RED)) parts.push('the red joker');
  if (cards.some((c) => rankKey(c) === BLACK)) parts.push('the black joker');
  if (n2) parts.push(n2 === 1 ? 'a 2' : `${['', '', 'two', 'three', 'four'][n2]} 2s`);
  return parts.join(', ').replace(/, ([^,]*)$/, ' and $1');
}

/** Why? after a hand: who went out and with what, how the stake was reached, and what was left */
export function explainHand(state, names) {
  if (!state.over || state.redeal) return [];
  const L = state.landlord, w = state.winner;
  const lines = [];
  const last = state.log.filter((e) => e.seat === w && e.cards).pop();
  const side = w === L ? 'the landlord' : 'the peasants';
  if (last) lines.push(`${names[w]} went out with ${last.combo.size <= 2 && last.combo.type !== 'rocket' ? cardsText(last.cards) : lower(describe(last.combo))}, a win for ${side}.`);
  lines.push(`${stakeText(state)}. The landlord ${w === L ? 'wins that from' : 'pays that to'} each peasant, so ${w === L ? 'takes' : 'loses'} twice the stake.`);
  const bombs = state.log.filter((e) => e.combo && (e.combo.type === 'bomb' || e.combo.type === 'rocket'));
  if (bombs.length) lines.push(`Each bomb or rocket doubles the stake: ${bombs.map((e) => `${names[e.seat]} played ${e.combo.type === 'rocket' ? 'the rocket' : lower(describe(e.combo))}`).join('; ')}, doubling it ${times(bombs.length)}.`);
  if (state.spring) lines.push('A spring: the landlord went out before either peasant played a card, which doubles the stake.');
  if (state.antiSpring) lines.push('An anti-spring: the peasants went out after the landlord’s first lead and nothing more, which doubles the stake.');
  for (let s = 0; s < 3; s++) {
    if (s === w) continue;
    const hand = sortCards(state.hands[s]);
    if (!hand.length) continue;
    const held = controlWords(hand);
    lines.push(`${names[s]} had ${hand.length} card${hand.length === 1 ? '' : 's'} left (${cardsText(hand)})${held ? `, still holding ${held}` : ''}.`);
  }
  const held = [0, 1, 2].filter((s) => s !== w && controlWords(state.hands[s]));
  if (held.length) lines.push('A 2 or a joker wins the lead back. Held to the end, it did nothing: play it in time to take the lead for your last plays.');
  return lines;
}
