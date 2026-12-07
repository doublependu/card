// Planning a Dou Dizhu hand as plays: the robots' core, Group, Pip's hints and Hint's order. Pure: runs in the worker, the page and Node.
//
// Suits don't matter in Dou Dizhu, so a hand is planned as counts per rank (15 ranks, 0-4 each) rather than as cards: two hands that
// differ only in suits are the same plan, which keeps the search small. A plan splits the hand into plays at the lowest cost, where a play
// costs a turn less the chance it wins the lead back ("control"): a 2 nobody can beat costs little, a lone 4 a whole turn, and a bomb or
// the rocket less than nothing (it takes the lead back, so it pays for a weak play elsewhere). Control is judged against the cards the
// robot hasn't seen played and how many enemy hands might hold a higher play.
//
// The search is the shared decompose()'s idea (always split off a play holding the lowest rank left, keep the cheapest) on rank counts,
// with one memo for the whole decision, so a robot can weigh every candidate play by the plan that's left after it.

import { countsOf, sortCards, rankKey, classifyCounts, ACE, TWO, BLACK, RED, RANKS_N } from '../rules/doudizhu.js';

const POW5 = Array.from({ length: RANKS_N }, (_, i) => 5 ** i);
export const codeOf = (cnt) => cnt.reduce((a, k, r) => a + k * POW5[r], 0);

/** The ranks' counts nobody has shown this seat: a full pack less its hand and the cards it remembers being played */
export function unseenCounts(hand, played = []) {
  const u = new Array(RANKS_N).fill(4);
  u[BLACK] = 1; u[RED] = 1;
  for (const c of hand) u[rankKey(c)]--;
  for (const c of played) u[rankKey(c)]--;
  return u.map((x) => Math.max(0, x));
}

// P(Binomial(u, p) >= w): the chance one hand holding a share p of the unseen cards has w of the u unseen cards of a rank
function atLeast(u, w, p) {
  if (w > u) return 0;
  let total = 0;
  for (let k = w; k <= u; k++) total += binom(u, k) * p ** k * (1 - p) ** (u - k);
  return total;
}
const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };

const WIDTH = { single: 1, pair: 2, triple: 3, triple1: 3, triple2: 3, straight: 1, pairs: 2, plane: 3, plane1: 3, plane2: 3, four2: 4, four4: 4 };

/**
 * How likely a play is to win the round if played now (0-1). unseen: rank counts; opps: enemy hands (2 for the landlord, 1 for a
 * peasant); share: the part of the unseen cards one enemy hand holds; maxOpp: the largest enemy hand (a hand smaller than the play
 * can't follow it).
 */
export function control(combo, { unseen, opps = 2, share = 0.5, maxOpp = 20 }) {
  const q = (r, w) => atLeast(unseen[r], w, share);
  const rocket = unseen[BLACK] && unseen[RED] ? opps * share * share : 0;
  if (combo.type === 'rocket') return 1;
  let bombs = rocket;
  if (combo.type === 'bomb') {
    for (let r = combo.rank + 1; r <= TWO; r++) bombs += opps * q(r, 4);
    return 1 / (1 + 3 * bombs);
  }
  if (maxOpp < combo.size) return 1;
  for (let r = 0; r <= TWO; r++) bombs += opps * q(r, 4);
  const w = WIDTH[combo.type];
  const L = combo.len;
  const top = combo.type === 'single' ? RED : ['straight', 'pairs', 'plane', 'plane1', 'plane2'].includes(combo.type) ? ACE : TWO;
  let e = 0;
  for (let hi = combo.rank + 1; hi <= top; hi++) {
    let p = 1;
    for (let r = hi - L + 1; r <= hi && p > 0; r++) p *= q(r, w);
    e += opps * p;
  }
  return 1 / (1 + 2.5 * (e + 0.4 * bombs));
}

/** The plays a plan is made of, as rank counts: [{ need: [[rank, k]], type, rank, len, size }] for a hand's counts */
export function planPlays(cnt) {
  const out = [];
  const add = (need, extra = {}) => {
    const c = new Array(RANKS_N).fill(0);
    for (const [r, k] of need) c[r] += k;
    const size = need.reduce((a, [, k]) => a + k, 0);
    const combo = classifyCounts(c, size);
    if (combo) out.push({ need: c.map((k, r) => [r, k]).filter(([, k]) => k), code: codeOf(c), combo, ...extra });
  };
  for (let r = 0; r < RANKS_N; r++) {
    if (cnt[r] >= 1) add([[r, 1]]);
    if (cnt[r] >= 2 && r <= TWO) add([[r, 2]]);
    if (cnt[r] >= 3) {
      add([[r, 3]]);
      for (let k = 0; k < RANKS_N; k++) {
        if (k === r || !cnt[k]) continue;
        add([[r, 3], [k, 1]]);
        if (cnt[k] >= 2 && k <= TWO) add([[r, 3], [k, 2]]);
      }
    }
    if (cnt[r] === 4) add([[r, 4]]);
  }
  if (cnt[BLACK] && cnt[RED]) add([[BLACK, 1], [RED, 1]]);
  // Runs: straights (5+), pairs in a row (3+), airplanes (2+, with the cheapest wings: the lowest singles or pairs not in the run)
  for (let lo = 0; lo <= ACE; lo++) {
    for (let hi = lo; hi <= ACE && cnt[hi] >= 1; hi++) if (hi - lo >= 4) add(span(lo, hi, 1));
    for (let hi = lo; hi <= ACE && cnt[hi] >= 2; hi++) if (hi - lo >= 2) add(span(lo, hi, 2));
    for (let hi = lo; hi <= ACE && cnt[hi] >= 3; hi++) {
      if (hi - lo < 1) continue;
      const core = span(lo, hi, 3);
      const k = hi - lo + 1;
      add(core);
      const outside = [];
      for (let r = 0; r < RANKS_N; r++) if ((r < lo || r > hi) && cnt[r]) outside.push(r);
      const singles = outside.filter((r) => cnt[r] === 1 && r < BLACK).slice(0, k);
      if (singles.length === k) add([...core, ...singles.map((r) => [r, 1])]);
      const lowest = [];
      for (const r of outside) for (let i = 0; i < Math.min(2, cnt[r]) && lowest.length < k; i++) if (r < BLACK) lowest.push(r);
      if (lowest.length === k && lowest.join() !== singles.join()) add([...core, ...lowest.map((r) => [r, 1])]);
      const pairs = outside.filter((r) => cnt[r] === 2 && r <= TWO).slice(0, k);
      if (pairs.length === k) add([...core, ...pairs.map((r) => [r, 2])]);
    }
  }
  return out;
}

const span = (lo, hi, w) => Array.from({ length: hi - lo + 1 }, (_, i) => [lo + i, w]);

/**
 * A planner for one hand: plan(cards) → { cost, plays: [{ cards, combo, control, cost }] } for any part of the hand, sharing one memo.
 * opts: { unseen (rank counts), opps, share, maxOpp, budget (search nodes, after which the best found so far stands) }
 */
export function makePlanner(hand, { unseen = unseenCounts(hand), opps = 2, share = 0.5, maxOpp = 20, budget = 60000 } = {}) {
  const H = sortCards(hand);
  const full = countsOf(H);
  const list = planPlays(full).map((p) => {
    const ctl = control(p.combo, { unseen, opps, share, maxOpp });
    const t = p.combo.type;
    const cost = t === 'rocket' ? -0.55 : t === 'bomb' ? -0.25 - 0.2 * ctl : 1 - 0.9 * ctl;
    return { ...p, control: ctl, cost };
  });
  const byRank = Array.from({ length: RANKS_N }, () => []);
  for (const p of list) for (const [r] of p.need) byRank[r].push(p);
  const memo = new Map([[0, { cost: 0, pick: null }]]);
  const cnt = full.slice();
  let nodes = 0;
  function best(code) {
    const known = memo.get(code);
    if (known) return known;
    let low = 0;
    while (!cnt[low]) low++;
    let result = null;
    for (const p of byRank[low]) {
      let fits = true;
      for (const [r, k] of p.need) if (cnt[r] < k) { fits = false; break; }
      if (!fits) continue;
      if (++nodes > budget && result) break;
      for (const [r, k] of p.need) cnt[r] -= k;
      const rest = best(code - p.code);
      for (const [r, k] of p.need) cnt[r] += k;
      const total = rest.cost + p.cost;
      if (!result || total < result.cost - 1e-9) result = { cost: total, pick: p };
    }
    memo.set(code, result);
    return result;
  }
  /** Runs the search from counts `c` (a part of the hand) */
  const solve = (c) => {
    for (let r = 0; r < RANKS_N; r++) cnt[r] = c[r];
    const out = best(codeOf(c));
    for (let r = 0; r < RANKS_N; r++) cnt[r] = full[r];
    return out;
  };
  function plan(cards = H) {
    const c = countsOf(cards);
    const out = solve(c);
    const plays = [];
    const left = c.slice();
    while (left.some((x) => x)) {
      const r = solve(left);
      plays.push(r.pick);
      for (const [rank, k] of r.pick.need) left[rank] -= k;
    }
    // Cards for each play: the hand's own, lowest-sorted first
    const pool = sortCards(cards);
    return {
      cost: out.cost,
      plays: plays.map((p) => {
        const picked = [];
        for (const [r, k] of p.need) {
          let n = k;
          for (let i = 0; i < pool.length && n; i++) if (rankKey(pool[i]) === r) { picked.push(pool[i]); pool.splice(i, 1); i--; n--; }
        }
        return { cards: sortCards(picked), combo: p.combo, control: p.control, cost: p.cost };
      })
    };
  }
  /** The plan's cost for the hand without `cards` */
  const costWithout = (cards) => {
    const c = full.slice();
    for (const x of cards) c[rankKey(x)]--;
    return solve(c).cost;
  };
  const costOf = (cards) => solve(countsOf(cards)).cost;
  /** A play's control and cost, from its cards */
  const info = (combo) => {
    const ctl = control(combo, { unseen, opps, share, maxOpp });
    const t = combo.type;
    return { control: ctl, cost: t === 'rocket' ? -0.55 : t === 'bomb' ? -0.25 - 0.2 * ctl : 1 - 0.9 * ctl };
  };
  return { plan, costWithout, costOf, info, hand: H, get nodes() { return nodes; } };
}

/** Group: the hand arranged into the plays a robot would make, bombs first, then runs, triples, pairs and singles */
const GROUP_ORDER = { rocket: 0, bomb: 1, plane: 2, plane1: 2, plane2: 2, straight: 3, pairs: 4, triple: 5, triple1: 5, triple2: 5, four2: 1, four4: 1, pair: 6, single: 7 };
export function groupHand(hand, opts = {}) {
  if (!hand.length) return [];
  const { plays } = makePlanner(hand, opts).plan();
  return plays.map((p) => p.cards).sort((a, b) => {
    const ca = classifyCounts(countsOf(a), a.length), cb = classifyCounts(countsOf(b), b.length);
    return GROUP_ORDER[ca.type] - GROUP_ORDER[cb.type] || ca.rank - cb.rank;
  });
}
