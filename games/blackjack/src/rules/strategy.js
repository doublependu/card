// Basic strategy, computed for the rules in play rather than typed in (plan 1, Part 4). A small combinatorial calculator:
//
//   1. For each of the player's first two cards and the dealer's up card, those three come out of a shoe of `decks` packs, and every
//      later card is drawn from what's left at those odds (a fixed composition: the usual close approximation).
//   2. The dealer's final totals follow from the up card by recursion (stand on 17, or hit soft 17), given no blackjack when the dealer
//      peeks, or with blackjack as an outcome in the no-hole-card game.
//   3. Each play's expected value per point staked: stand; hit (then play on at best: hit or stand); double (one card, twice the stake);
//      split (each hand from the one card, doubling after a split when allowed; split hands aren't split again here, a small
//      understatement); late surrender (-½, or the whole stake when the dealer turns up blackjack in the no-hole-card game).
//   4. The chart is total-dependent, like a printed one: for each total (or pair) and up card, the play with the best value averaged
//      over the two-card hands that make it, weighted by how likely each is. Codes, as printed charts have them: H hit, S stand,
//      Dh double (else hit), Ds double (else stand), P split, Rh / Rs / Rp surrender (else hit / stand / split).
//
// houseEdge(rules) plays that chart over every first two cards and up card: what a player of perfect basic strategy loses per hand, in
// points. tests/strategy.test.mjs checks the chart against a published one for the same rules, and tools/balance.mjs checks the edge
// against two million simulated hands.

import { DEFAULT_OPTIONS } from './blackjack.js';

const VALUES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const UPS = VALUES;

/** The shoe's count of each value (2-9 four a pack, 10s sixteen, aces four) */
function shoeCounts(decks) {
  const c = {};
  for (const v of VALUES) c[v] = (v === 10 ? 16 : 4) * decks;
  return c;
}

const probsOf = (counts) => {
  const n = VALUES.reduce((a, v) => a + counts[v], 0);
  const p = {};
  for (const v of VALUES) p[v] = counts[v] / n;
  return p;
};

/**
 * The player's odds for the next card. After the peek with an ace or a ten showing, the hole card is known not to make blackjack: it's
 * one of the other cards, which leaves a little more of what it can't be (a ten under an ace) for the player.
 */
function peeked(counts, up, o) {
  const p = probsOf(counts);
  if (!o.peek || (up !== 11 && up !== 10)) return p;
  const not = up === 11 ? 10 : 11;
  const n = VALUES.reduce((a, v) => a + counts[v], 0);
  const holeN = n - counts[not];
  const q = {};
  for (const v of VALUES) {
    // Over the hole card (any value but `not`): the chance of v next, from what's left
    let x = 0;
    for (const hv of VALUES) {
      if (hv === not || !counts[hv]) continue;
      x += (counts[hv] / holeN) * ((counts[v] - (hv === v ? 1 : 0)) / (n - 1));
    }
    q[v] = x;
  }
  return q;
}

/**
 * The dealer's final totals from `up`, drawing at odds `p`: { 17, 18, 19, 20, 21, bust, bj }. With the peek, given no blackjack (the
 * second card can't make one); without it, blackjack is an outcome.
 */
export function dealerOdds(up, p, { h17 = false, peek = true } = {}) {
  const memo = new Map();
  // hard: the sum with aces as 1; ace: holding one; cards: how many
  const rec = (hard, ace, cards) => {
    const soft = ace && hard + 10 <= 21;
    const t = soft ? hard + 10 : hard;
    if (hard > 21) return { bust: 1 };
    if (cards === 2 && t === 21) return { bj: 1 };
    if (cards >= 2 && (t > 17 || (t === 17 && !(soft && h17)))) return { [t]: 1 };
    const key = `${hard}:${ace}:${Math.min(cards, 3)}`;
    if (memo.has(key)) return memo.get(key);
    const out = {};
    let norm = 1;
    const skip = new Set();
    if (cards === 1 && peek) {
      if (up === 11) { skip.add(10); norm = 1 - p[10]; }
      if (up === 10) { skip.add(11); norm = 1 - p[11]; }
    }
    for (const v of VALUES) {
      if (skip.has(v)) continue;
      const w = p[v] / norm;
      const r = rec(hard + (v === 11 ? 1 : v), ace || v === 11, cards + 1);
      for (const k in r) out[k] = (out[k] ?? 0) + w * r[k];
    }
    memo.set(key, out);
    return out;
  };
  const r = rec(up === 11 ? 1 : up, up === 11, 1);
  return { 17: 0, 18: 0, 19: 0, 20: 0, 21: 0, bust: 0, bj: 0, ...r };
}

/** Standing on `t` (not a natural) against the dealer's odds: per point staked */
function standValue(t, D) {
  if (t > 21) return -1;
  let ev = D.bust - D.bj;
  for (const d of [17, 18, 19, 20, 21]) ev += d < t ? D[d] : d > t ? -D[d] : 0;
  // Under 17 every dealer total that stands beats it
  return ev;
}

/** The values of each play for a hand (hard sum, holding an ace), drawing at odds p against dealer odds D */
function playValues(p, D) {
  const best = new Map();
  const handTotal = (hard, ace) => (ace && hard + 10 <= 21 ? hard + 10 : hard);
  // Hit or stand, at best, from here on
  const E = (hard, ace) => {
    if (hard > 21) return -1;
    const t = handTotal(hard, ace);
    if (t === 21) return standValue(21, D);
    const key = `${hard}:${ace}`;
    if (best.has(key)) return best.get(key);
    const v = Math.max(standValue(t, D), hit(hard, ace));
    best.set(key, v);
    return v;
  };
  const hit = (hard, ace) => VALUES.reduce((a, v) => a + p[v] * E(hard + (v === 11 ? 1 : v), ace || v === 11), 0);
  const dbl = (hard, ace) => 2 * VALUES.reduce((a, v) => { const h = hard + (v === 11 ? 1 : v); return a + p[v] * (h > 21 ? -1 : standValue(handTotal(h, ace || v === 11), D)); }, 0);
  return { E, hit, dbl, stand: (hard, ace) => standValue(handTotal(hard, ace), D), handTotal };
}

const key = (a, b) => (a <= b ? `${a},${b}` : `${b},${a}`);

/**
 * Every first two cards against every up card: each play's value. Returns Map(up → Map('a,b' → { weight, stand, hit, double, split,
 * surrender, natural })) with weight the chance of those two cards given the up card.
 */
export function playTable(rules = {}) {
  const o = { ...DEFAULT_OPTIONS, ...rules };
  const out = new Map();
  for (const up of UPS) {
    const byHand = new Map();
    for (const a of VALUES) for (const b of VALUES) {
      if (a > b) continue;
      const counts = shoeCounts(o.decks);
      counts[up]--;
      const n0 = VALUES.reduce((s, v) => s + counts[v], 0);
      // The chance of a then b (or b then a) given the up card
      let w = (counts[a] / n0) * ((counts[b] - (a === b ? 1 : 0)) / (n0 - 1));
      if (a !== b) w *= 2;
      counts[a]--; counts[b]--;
      const p = probsOf(counts);
      const D = dealerOdds(up, p, o);
      const pv = playValues(peeked(counts, up, o), D);
      const hard = (a === 11 ? 1 : a) + (b === 11 ? 1 : b);
      const ace = a === 11 || b === 11;
      const t = pv.handTotal(hard, ace);
      const natural = t === 21;
      const row = { weight: w, natural, stand: pv.stand(hard, ace), hit: pv.hit(hard, ace), double: pv.dbl(hard, ace), surrender: -0.5 - 0.5 * D.bj };
      if (a === b) {
        // Each hand from one card: split aces take one card; other hands play on (doubling after a split if allowed)
        const one = VALUES.reduce((s, v) => {
          const h = (a === 11 ? 1 : a) + (v === 11 ? 1 : v);
          const ac = a === 11 || v === 11;
          let ev;
          if (a === 11 && !o.hitSplitAces) ev = pv.stand(h, ac);
          else ev = Math.max(pv.E(h, ac), o.das ? pv.dbl(h, ac) : -Infinity);
          return s + p[v] * ev;
        }, 0);
        row.split = 2 * one;
      }
      // In the no-hole-card game D holds the dealer's blackjack (D.bj): it takes every play's stake, a surrender's whole point too
      byHand.set(key(a, b), row);
    }
    out.set(up, byHand);
  }
  return out;
}

const PLAYS = ['stand', 'hit', 'double', 'split', 'surrender'];

/** The best of the plays allowed, by value: the chart's code for it */
function codeFor(values, allowed) {
  const ranked = PLAYS.filter((k) => allowed.includes(k) && values[k] !== undefined).sort((a, b) => values[b] - values[a]);
  const top = ranked[0];
  const fallback = ranked.find((k) => k === 'hit' || k === 'stand');
  if (top === 'double') return fallback === 'stand' ? 'Ds' : 'Dh';
  if (top === 'surrender') {
    const next = ranked.find((k) => k === 'hit' || k === 'stand' || k === 'split');
    return next === 'split' ? 'Rp' : next === 'stand' ? 'Rs' : 'Rh';
  }
  if (top === 'split') return 'P';
  return top === 'hit' ? 'H' : 'S';
}

/**
 * The chart for the rules: { hard: {5..21: {2..11: code}}, soft: {13..21: …}, pairs: {2..11: …} }, the plays weighed over the two-card
 * hands that make each total
 */
export function chart(rules = {}) {
  const o = { ...DEFAULT_OPTIONS, ...rules };
  const table = playTable(o);
  const hard = {}, soft = {}, pairs = {};
  const base = ['stand', 'hit', 'double', ...(o.surrender ? ['surrender'] : [])];
  for (const up of UPS) {
    const sums = new Map();
    for (const [k, row] of table.get(up)) {
      const [a, b] = k.split(',').map(Number);
      if (row.natural) continue;
      if (a === b) {
        (pairs[a] ??= {})[up] = codeFor(row, [...base, 'split']);
        continue;
      }
      const isSoft = a === 11 || b === 11;
      const t = isSoft ? a + b : a + b;
      const id = `${isSoft ? 's' : 'h'}${t}`;
      const acc = sums.get(id) ?? { weight: 0, stand: 0, hit: 0, double: 0, surrender: 0 };
      acc.weight += row.weight;
      for (const play of ['stand', 'hit', 'double', 'surrender']) acc[play] += row.weight * row[play];
      sums.set(id, acc);
    }
    // Pairs make hard totals too (a 4 from 2-2, a 20 from 10-10), for a hand that can't split
    for (const [k, row] of table.get(up)) {
      const [a, b] = k.split(',').map(Number);
      if (a !== b || a === 11) continue;
      const id = `h${a + b}`;
      const acc = sums.get(id) ?? { weight: 0, stand: 0, hit: 0, double: 0, surrender: 0 };
      acc.weight += row.weight;
      for (const play of ['stand', 'hit', 'double', 'surrender']) acc[play] += row.weight * row[play];
      sums.set(id, acc);
    }
    for (const [id, acc] of sums) {
      const t = Number(id.slice(1));
      const values = {};
      for (const play of ['stand', 'hit', 'double', 'surrender']) values[play] = acc[play] / acc.weight;
      (id[0] === 's' ? (soft[t] ??= {}) : (hard[t] ??= {}))[up] = codeFor(values, base);
    }
  }
  // Totals two cards can't make (hard 21, three-card hands only): stand
  for (let t = 5; t <= 21; t++) for (const up of UPS) (hard[t] ??= {})[up] ??= t >= 17 ? 'S' : 'H';
  for (let t = 13; t <= 21; t++) for (const up of UPS) (soft[t] ??= {})[up] ??= t >= 19 ? 'S' : 'H';
  return { hard, soft, pairs };
}

const cache = new Map();
/** The chart for these rules, worked out once */
export function chartFor(rules = {}) {
  const o = { ...DEFAULT_OPTIONS, ...rules };
  const k = JSON.stringify([o.decks, o.h17, o.peek, o.das, o.surrender, o.hitSplitAces]);
  if (!cache.has(k)) cache.set(k, chart(o));
  return cache.get(k);
}

/**
 * The chart's play for a hand: 'hit' | 'stand' | 'double' | 'split' | 'surrender', given the plays allowed now (a double or surrender
 * only on two cards) and the code it came from
 */
export function basicPlay(rules, cards, up, allowed) {
  const ch = chartFor(rules);
  const vs = cards.map(valueOfCard);
  const u = up;
  let hardSum = 0, ace = false;
  for (const v of vs) { hardSum += v === 11 ? 1 : v; if (v === 11) ace = true; }
  const soft = ace && hardSum + 10 <= 21;
  const t = soft ? hardSum + 10 : hardSum;
  let code;
  if (vs.length === 2 && vs[0] === vs[1] && allowed.includes('split')) code = ch.pairs[vs[0]][u];
  if (!code || (code !== 'P' && code !== 'Rp')) code = soft ? ch.soft[Math.min(21, Math.max(13, t))][u] : t <= 4 ? 'H' : ch.hard[Math.min(21, t)][u];
  const can = (k) => allowed.includes(k);
  const play = {
    H: 'hit', S: 'stand',
    Dh: can('double') ? 'double' : 'hit', Ds: can('double') ? 'double' : 'stand', P: can('split') ? 'split' : null,
    Rh: can('surrender') ? 'surrender' : 'hit', Rs: can('surrender') ? 'surrender' : 'stand', Rp: can('surrender') ? 'surrender' : 'split'
  }[code];
  // A pair the chart splits that can't be split now (four hands already): its total's play
  if (!play || !can(play)) {
    const code2 = soft ? ch.soft[Math.min(21, Math.max(13, t))][u] : t <= 4 ? 'H' : ch.hard[Math.min(21, t)][u];
    const p2 = { H: 'hit', S: 'stand', Dh: can('double') ? 'double' : 'hit', Ds: can('double') ? 'double' : 'stand', Rh: can('surrender') ? 'surrender' : 'hit', Rs: can('surrender') ? 'surrender' : 'stand' }[code2] ?? 'stand';
    return { play: can(p2) ? p2 : 'stand', code: code2 };
  }
  return { play, code };
}

/** A card id's blackjack value (as in blackjack.js, without the import cycle in the worker) */
function valueOfCard(c) {
  const r = (c % 54) >> 2;
  return r === 12 ? 11 : r >= 8 ? 10 : r + 2;
}

/**
 * The house's edge against perfect basic strategy for the rules, per hand (positive: the player loses that much a hand on average).
 * Each first two cards and up card, played by the chart; naturals paid; with the peek, a dealer blackjack ends the hand at once.
 */
export function houseEdge(rules = {}) {
  const o = { ...DEFAULT_OPTIONS, ...rules };
  const table = playTable(o);
  const ch = chartFor(o);
  let ev = 0;
  for (const up of UPS) {
    const counts = shoeCounts(o.decks);
    const pUp = counts[up] / VALUES.reduce((a, v) => a + counts[v], 0);
    for (const [k, row] of table.get(up)) {
      const [a, b] = k.split(',').map(Number);
      // The dealer's blackjack, given the up card and these two cards out
      const c = shoeCounts(o.decks);
      c[up]--; c[a]--; c[b]--;
      const n = VALUES.reduce((s, v) => s + c[v], 0);
      const pBj = up === 11 ? c[10] / n : up === 10 ? c[11] / n : 0;
      let x;
      if (row.natural) x = (1 - pBj) * o.bj;
      else {
        const code = a === b ? ch.pairs[a][up] : null;
        const t = a + b;
        const soft = a === 11 || b === 11;
        // A pair of aces kept together is a soft 12: hit
        const c2 = code === 'P' || code === 'Rp' ? code : soft ? (ch.soft[t]?.[up] ?? 'H') : ch.hard[t][up];
        const play = { H: 'hit', S: 'stand', Dh: 'double', Ds: 'double', P: 'split', Rh: 'surrender', Rs: 'surrender', Rp: 'surrender' }[c2];
        const v = row[play];
        // With the peek the values are given no dealer blackjack, which ends the hand first (-1); without it they include it
        x = o.peek ? pBj * -1 + (1 - pBj) * v : v;
      }
      ev += pUp * row.weight * x;
    }
  }
  return -ev;
}
