// Why? for blackjack: the reason for each basic-strategy play (the hint, the robots' reasons, the lessons), worked from the same
// calculator as the chart (the dealer's odds of busting from each up card), and after a hand, how your plays compared with the chart.

import { dealerOdds } from './rules/strategy.js';
import { DEFAULT_OPTIONS, total, valueOf, totalText, isBlackjack } from './rules/blackjack.js';
import { basicPlay } from './rules/strategy.js';

/** "a 6", "an 8", "a 10", "an ace" */
export const upName = (v) => (v === 11 ? 'an ace' : v === 8 ? 'an 8' : `a ${v}`);

const bustCache = new Map();
/** The dealer's chance of busting from an up card, for these rules, in whole percent */
export function bustPct(rules, up) {
  const o = { ...DEFAULT_OPTIONS, ...rules };
  const k = `${o.decks}:${o.h17}:${o.peek}:${up}`;
  if (!bustCache.has(k)) {
    const per = { 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4, 10: 16, 11: 4 };
    const p = Object.fromEntries(Object.entries(per).map(([v, c]) => [v, c / 52]));
    bustCache.set(k, Math.round(dealerOdds(up, p, o).bust * 100));
  }
  return bustCache.get(k);
}

/** One line on why `play` is the play for these cards against the up card's value */
export function whyPlay(rules, cards, up, play) {
  const { total: t, soft } = total(cards);
  const u = upName(up);
  const bust = bustPct(rules, up);
  const weak = up >= 2 && up <= 6;
  const pair = cards.length === 2 && valueOf(cards[0]) === valueOf(cards[1]);
  const pv = valueOf(cards[0]);
  if (play === 'split') {
    if (pv === 11) return 'Always split aces: each one starts a hand at 11.';
    if (pv === 8) return 'Always split 8s: 16 is the worst hand there is, and two hands from 8 do much better.';
    if (pv === 10) return `Splitting 10s breaks up a 20, which wins most of the time. (Against ${u} the dealer busts ${bust}% of the time, which tempts some players.)`;
    return `Split ${pv}s against ${u}: two hands that start from ${pv} do better than one hand of ${t}.`;
  }
  if (play === 'surrender') return `Surrender ${t} against ${u}: you'd lose more than half the time whatever you did, so take half the point back.`;
  if (play === 'double') {
    if (soft) return `Double soft ${t} against ${u}: one card can’t bust you, and the dealer busts ${bust}% of the time from ${u}.`;
    return `Double ${t} against ${u}: a 10-value card (4 in every 13) makes ${t + 10}, and you win twice as much.`;
  }
  if (play === 'stand') {
    if (pair && pv === 10) return '20 is a great hand: don’t split 10s, stand.';
    if (soft) return `Stand on soft ${t} against ${u}: ${t} is a good hand there.`;
    if (t >= 17) return `Stand on ${t}: any card over ${21 - t} busts you.`;
    if (weak) return `Stand on ${t} against ${u}: the dealer busts from ${u} about ${bust}% of the time, so let them take the risk.`;
    return `Standing on ${t} against ${u} only wins if the dealer busts (${bust}%).`;
  }
  // Hit
  if (soft) return `Hit soft ${t}: the ace counts as 1 if you'd go over, so one card can’t bust you${up >= 9 ? `, and the dealer will often make 19 or more from ${u}` : ''}.`;
  if (t <= 11) return `Hit ${t}: no card can bust you.`;
  if (weak) return `Hit ${t} against ${u}: with ${t} only a ${21 - t + 1} or more busts you, and ${t} will lose to any total the dealer makes.`;
  return `Hit ${t} against ${u}: the dealer makes 17 or more about ${100 - bust}% of the time from ${u}, and ${t} only wins if they bust.`;
}

/** Insurance, said plainly */
export const WHY_NO_INSURANCE = 'Insurance pays 2:1, but under an ace there’s a 10 less than one time in three: over many hands it loses. Say no.';

/**
 * After a hand: the dealer's hand, each seat's result, and your plays against the chart (with what the chart says where they differ).
 * `decisions`: your plays this hand, [{ cards, up, play, allowed }].
 */
export function explainHand(state, names, decisions = []) {
  const lines = [];
  const d = state.dealer.cards;
  lines.push(`The dealer had ${totalText(d)}${d.length === 2 && total(d).total === 21 ? ' (blackjack)' : ''}.`);
  state.spots.forEach((spot, s) => {
    const parts = spot.hands.map((h, k) => {
      const r = state.results[s].hands[k];
      const what = h.surrendered ? 'surrendered' : isBlackjack(h) ? 'blackjack' : totalText(h.cards);
      return `${what}${h.bet === 2 ? ' doubled' : ''}: ${r > 0 ? `+${r}` : r}`;
    });
    if (spot.insurance) parts.push(`insurance ${state.results[s].insurance > 0 ? '+1' : '−½'}`);
    lines.push(`${names[s]}: ${parts.join(', ')}.`);
  });
  for (const x of decisions) {
    if (x.play === 'insurance-yes') { lines.push(`You took insurance. ${WHY_NO_INSURANCE}`); continue; }
    if (x.play === 'insurance-no') continue;
    const book = basicPlay(state.options, x.cards, x.up, x.allowed).play;
    if (book !== x.play) lines.push(`With ${totalText(x.cards)} against ${upName(x.up)} you chose ${x.play}; the chart says ${book}. ${whyPlay(state.options, x.cards, x.up, book)}`);
  }
  const plays = decisions.filter((x) => !x.play.startsWith('insurance'));
  if (plays.length && plays.every((x) => basicPlay(state.options, x.cards, x.up, x.allowed).play === x.play)) lines.push('Every play you made was the chart’s play.');
  return lines;
}
