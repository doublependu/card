// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots (no planner, no search), so a
// robot weakness can't hide.
import { decide, COACH_LEVEL } from '../src/bots/decide.js';
import { legalFromView, isWild, levelKey, interpret } from '../src/rules/guandan.js';
import { rankOf, isJoker } from '@card/shared/cards/ids.js';
import { COACH } from '@card/shared/bots/robots.js';

const counts = (hand, level) => {
  const a = new Array(13).fill(0);
  for (const c of hand) if (!isJoker(c) && !isWild(c, level)) a[rankOf(c)]++;
  return a;
};

/** Solid's choice: a plain player's rules of thumb */
export function solidChoice(v) {
  const moves = legalFromView(v);
  if (!moves.length) return null;
  const level = v.level;
  if (v.phase === 'tribute') {
    if (v.tribute.step !== 'return') return moves[0];
    // Give back the lowest card that isn't part of a pair or more
    const n = counts(v.hand, level);
    const loose = moves.filter((m) => !isJoker(m.card) && !isWild(m.card, level) && n[rankOf(m.card)] === 1 && rankOf(m.card) !== level);
    return (loose.length ? loose : moves)[0];
  }
  const plays = moves.filter((m) => m.type === 'play');
  const pass = moves.find((m) => m.type === 'pass');
  if (!plays.length) return pass;
  const hand = v.hand;
  const out = plays.find((m) => m.cards.length === hand.length);
  if (out) return out;
  const n = counts(hand, level);
  const partner = (v.seat + 2) % 4;
  const opps = [(v.seat + 1) % 4, (v.seat + 3) % 4].filter((s) => !v.out.includes(s));
  const minOpp = Math.min(99, ...opps.map((s) => v.counts[s]));
  const pCount = v.out.includes(partner) ? 0 : v.counts[partner];
  const kind = (m) => m.as.split(':')[0].replace(/\d+$/, '');
  const isBomb = (m) => ['bomb', 'sflush', 'jokers'].includes(kind(m));
  const wild = (m) => m.cards.some((c) => isWild(c, level));
  const high = (m) => m.cards.some((c) => isJoker(c) || rankOf(c) === level);
  // A play "breaks" a rank if it takes some, not all, of a pair or more (a bomb's four or more are never broken for less)
  const breaks = (m) => {
    const took = new Array(13).fill(0);
    for (const c of m.cards) if (!isJoker(c) && !isWild(c, level)) took[rankOf(c)]++;
    return took.some((t, r) => t > 0 && t < n[r] && (n[r] >= 4 || (n[r] >= 2 && kind(m) !== 'fullhouse')));
  };
  const bombs = plays.filter(isBomb);
  const clean = (m) => !isBomb(m) && !wild(m) && !breaks(m);
  if (!v.top) {
    // An opponent nearly out: lead more cards than they hold, or else the highest single
    if (minOpp <= 2) {
      const big = plays.filter((m) => !isBomb(m) && m.cards.length > minOpp && !wild(m));
      if (big.length) return big[0];
      const singles = plays.filter((m) => m.cards.length === 1);
      if (singles.length) return singles[singles.length - 1];
    }
    // A partner nearly out: lead low
    if (pCount && pCount <= 2 && minOpp > 4) {
      const single = plays.find((m) => m.cards.length === 1 && clean(m));
      if (single) return single;
    }
    // The lowest many-card play that breaks nothing, then the lowest pair or triple, then the lowest single
    const order = ['straight', 'tube', 'plate', 'fullhouse', 'triple', 'pair', 'single'];
    const lowRank = (m) => Math.min(...m.cards.map((c) => levelKey(c, level)));
    for (const k of order) {
      const list = plays.filter((m) => kind(m) === k && clean(m) && !high(m));
      if (list.length) {
        const best = list.sort((a, b) => lowRank(a) - lowRank(b))[0];
        // Don't lead a run or full house built of high cards while low singles are waiting
        if (['straight', 'tube', 'plate', 'fullhouse'].includes(k) && lowRank(best) >= 9) continue;
        return best;
      }
    }
    return plays.find((m) => !isBomb(m)) ?? plays[0];
  }
  // Following: never over the partner; the lowest clean play that beats; late in the hand anything; then a bomb
  if (v.top.seat === partner) return pass;
  const late = hand.length <= 8 || minOpp <= 5;
  const fits = plays.filter((m) => clean(m) && (late || !high(m) || v.top.combo.rank >= 10));
  if (fits.length) return fits[0];
  if (late) {
    const any = plays.filter((m) => !isBomb(m));
    if (any.length) return any[0];
  }
  if (!bombs.length) return pass;
  // Holding a bomb: first any ordinary play that leaves the bomb whole, else the bomb (a plain player bombs rather than give up the lead)
  const took = (m) => { const t = new Array(13).fill(0); for (const c of m.cards) if (!isJoker(c) && !isWild(c, level)) t[rankOf(c)]++; return t; };
  const soft = plays.filter((m) => !isBomb(m) && took(m).every((t, r) => !t || t === n[r] || n[r] < 4));
  return soft[0] ?? bombs[0];
}

export const POLICIES = {
  /** The first legal move: the lowest play when leading, the lowest that beats when following */
  novice(v) {
    return legalFromView(v)[0];
  },
  solid: solidChoice,
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: COACH_LEVEL, persona: COACH, seed: `learn-${v.log.length}-${v.hand.length}` });
  }
};

export { interpret };
