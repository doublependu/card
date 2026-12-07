// Planning a Big Two hand as plays: the robots' core, Pip's hints and Hint's order. Pure: runs in the worker, the page and Node.
//
// A plan splits the hand into plays (singles, pairs, triples, five-card hands) at the lowest cost, where a play costs a turn less the
// chance it wins the lead back ("control"): a 2♠ nobody can beat costs almost nothing, a lone 4 a whole turn. Control is judged
// against the cards the robot hasn't seen played (so it counts 2s and aces as they go) and the cards each opponent still holds (a
// five-card hand nobody has five cards to beat is a sure winner).
//
// The search is the shared decompose()'s (always split off a play holding the lowest card, keep the cheapest), on bitmasks over the hand
// with one memo for the whole decision, so a robot can weigh every candidate play by the plan that's left after it without starting
// again each time. See the shared request in ai/next_0/big-two.md.

import { allPlays, value, rankKey, suitKey, byValue, ALL } from '../rules/bigtwo.js';

/** How likely a play is to win the round if played now (0-1), given the cards still unseen and the largest opposing hand */
export function control(combo, cards, unseen, maxOpp) {
  if (maxOpp < combo.size) return 1;
  if (combo.size === 1) {
    const v = value(cards[0]);
    let higher = 0;
    for (const c of unseen) if (value(c) > v) higher++;
    return higher === 0 ? 1 : 1 / (1 + 1.6 * higher);
  }
  if (combo.size === 2 || combo.size === 3) {
    // Higher sets the opponents might hold: a rank above with enough unseen cards, weighted by how likely one hand holds them
    const k = combo.size;
    const byRank = new Array(13).fill(0);
    for (const c of unseen) byRank[rankKey(c)]++;
    let e = 0;
    for (let r = combo.rank + 1; r < 13; r++) {
      const u = byRank[r];
      if (u >= k) e += k === 2 ? (u === 2 ? 0.33 : u === 3 ? 0.8 : 1) : (u === 3 ? 0.12 : 0.45);
    }
    // The same rank with a higher suit (pairs): the two unseen cards of my rank, if they top my high card
    if (k === 2 && byRank[combo.rank] >= 2) {
      const mine = suitKey(combo.high);
      const higherSame = unseen.filter((c) => rankKey(c) === combo.rank && suitKey(c) > mine).length;
      if (higherSame) e += 0.33;
    }
    return e === 0 ? 1 : 1 / (1 + 2.5 * e);
  }
  // Five-card hands: by kind, stronger as the opponents' hands shrink
  const base = [0.22 + 0.02 * combo.seq, 0.42 + 0.04 * Math.floor(combo.key / 13 ** 5), 0.7 + 0.01 * combo.key, 0.93, 1][combo.kindIndex] ?? 0.3;
  const shrink = maxOpp >= 10 ? 1 : 0.6 + 0.04 * maxOpp;
  return Math.min(1, base / shrink);
}

/** The cards a seat hasn't seen: not in its hand, and not remembered as played */
export function unseenFor(v, remembered = v.played) {
  const known = new Set([...v.hand, ...remembered]);
  return ALL.filter((c) => !known.has(c));
}

/**
 * A planner for one hand: plan(cards) → { cost, plays: [{ cards, combo, control, cost }] } for any subset of the hand, sharing one memo.
 * opts: { unseen (cards), maxOpp (largest opposing hand), budget (search nodes before falling back to singles) }
 */
export function makePlanner(hand, { unseen = [], maxOpp = 13, budget = 20000 } = {}) {
  const H = hand.slice().sort(byValue);
  const bit = new Map(H.map((c, i) => [c, 1 << i]));
  const maskOf = (cards) => cards.reduce((m, c) => m | (bit.get(c) ?? 0), 0);
  const list = allPlays(H).map((p) => {
    const ctl = control(p.combo, p.cards, unseen, maxOpp);
    return { ...p, mask: maskOf(p.cards), control: ctl, cost: 1 - 0.95 * ctl };
  });
  const byBit = H.map((_, i) => list.filter((p) => p.mask & (1 << i)));
  const memo = new Map([[0, { cost: 0, pick: null }]]);
  let nodes = 0;
  function best(mask) {
    const known = memo.get(mask);
    if (known) return known;
    const low = mask & -mask;
    const i = 31 - Math.clz32(low);
    let result = null;
    for (const p of byBit[i]) {
      if (p.mask & ~mask) continue;
      if (++nodes > budget && result) break;
      const rest = best(mask & ~p.mask);
      const total = rest.cost + p.cost;
      if (!result || total < result.cost - 1e-9) result = { cost: total, pick: p };
    }
    memo.set(mask, result);
    return result;
  }
  const full = maskOf(H);
  function plan(cards = H) {
    let mask = cards === H ? full : maskOf(cards);
    const out = best(mask);
    const plays = [];
    while (mask) {
      const r = best(mask);
      plays.push(r.pick);
      mask &= ~r.pick.mask;
    }
    return { cost: out.cost, plays };
  }
  /** The plan's cost after playing `cards` (the rest of the hand) */
  const costWithout = (cards) => best(full & ~maskOf(cards)).cost;
  const info = (cards) => list.find((p) => p.mask === maskOf(cards)) ?? null;
  return { plan, costWithout, info, plays: list, hand: H, get nodes() { return nodes; } };
}
