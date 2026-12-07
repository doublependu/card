// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots (no planner, no search), so a robot
// weakness can't hide.
import { decide, COACH_LEVEL } from '../src/bots/decide.js';
import { legalFromView, classify, countsOf, rankKey, TWO, BLACK, RED, ACE } from '../src/rules/doudizhu.js';
import { COACH } from '@card/shared/bots/robots.js';

const BOMBISH = new Set(['bomb', 'rocket']);
const isBomb = (cards) => BOMBISH.has(classify(cards)?.type);

/** Solid's bid: a count of control cards (jokers, 2s, bombs, aces) against its loose low singles */
export function solidBid(v) {
  const n = countsOf(v.hand);
  let points = n[RED] * 2 + n[BLACK] * 1.5 + n[TWO] + n[ACE] * 0.5;
  for (let r = 0; r <= TWO; r++) if (n[r] === 4) points += 2;
  for (let r = 0; r < 8; r++) if (n[r] === 1 && !(n[r - 1] && n[r + 1])) points -= 0.4;
  const worth = points >= 6.5 ? 3 : points >= 5 ? 2 : points >= 3.5 ? 1 : 0;
  return { type: 'bid', seat: v.seat, bid: worth > v.high ? worth : 0 };
}

/** Solid's choice: a plain player's rules of thumb */
export function solidChoice(v) {
  if (v.phase === 'bid') return solidBid(v);
  const moves = legalFromView(v);
  const plays = moves.filter((m) => m.type === 'play');
  const pass = moves.find((m) => m.type === 'pass');
  if (!plays.length) return pass;
  const hand = v.hand;
  const n = countsOf(hand);
  const L = v.landlord;
  const me = v.seat;
  const enemies = me === L ? [0, 1, 2].filter((s) => s !== me) : [L];
  const partner = me === L ? -1 : 3 - L - me;
  const enemyMin = Math.min(...enemies.map((s) => v.counts[s]));
  const late = hand.length <= 6 || enemyMin <= 3;
  const high = (cards) => cards.some((c) => rankKey(c) >= TWO);
  // A play is "loose" if it uses whole groups of a rank (it doesn't split a pair, a triple or a bomb to make it)
  const loose = (cards) => cards.every((c) => cards.filter((x) => rankKey(x) === rankKey(c)).length >= n[rankKey(c)] || (n[rankKey(c)] === 3 && classify(cards)?.type?.startsWith('triple')));
  const out = plays.find((m) => m.cards.length === hand.length);
  if (out) return out;
  if (!v.top) {
    const quiet = plays.filter((m) => !isBomb(m.cards) && (late || !high(m.cards)));
    if (enemyMin === 1) {
      const multi = quiet.filter((m) => m.cards.length > 1);
      if (multi.length) return multi.reduce((a, b) => (b.cards.length > a.cards.length ? b : a));
      return plays.filter((m) => m.cards.length === 1).pop() ?? plays[0];
    }
    // The longest loose play holding the lowest card: a run, an airplane, a triple with the lowest single, a pair, a single
    const lowest = hand[0];
    const withLow = quiet.filter((m) => m.cards.includes(lowest) && loose(m.cards));
    if (withLow.length) return withLow.reduce((a, b) => (b.cards.length > a.cards.length ? b : a));
    return quiet.find((m) => loose(m.cards)) ?? quiet[0] ?? plays[0];
  }
  // Following: let a partner win; otherwise the lowest loose play, saving 2s and jokers until late, and bombs for an enemy nearly out
  if (v.top.seat === partner) return pass;
  const urgent = v.counts[v.top.seat] <= 2;
  const fit = plays.filter((m) => !isBomb(m.cards) && loose(m.cards) && (late || urgent || !high(m.cards)));
  if (fit.length) return urgent && v.top.combo.type === 'single' ? fit[fit.length - 1] : fit[0];
  const bombs = plays.filter((m) => isBomb(m.cards));
  if (bombs.length && (urgent || hand.length - bombs[0].cards.length <= 4)) return bombs[0];
  if (late || urgent) return plays.find((m) => !isBomb(m.cards)) ?? pass;
  return pass;
}

export const POLICIES = {
  /** The first legal move: a pass in the auction, the lowest single on a lead, the lowest play that beats when following */
  novice(v) {
    return legalFromView(v)[0];
  },
  solid: solidChoice,
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: COACH_LEVEL, persona: COACH, seed: `learn-${v.log.length}-${v.hand.length}` });
  }
};
