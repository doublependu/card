// Planning a Guandan hand as plays: the robots' core, Pip's hints and Group. Pure: runs in the worker, the page and Node.
//
// Suits don't matter in Guandan except for straight flushes, so the plan works on how many cards of each rank the hand holds (plus its
// wilds and jokers): far fewer states than sets of cards, and one memo serves every candidate move of a decision. A plan splits the hand
// into plays at the lowest cost, where an ordinary play costs a turn less its chance of winning the round ("control", judged against the
// cards the robot hasn't seen and the opponents' hand sizes), and a bomb costs less than nothing: it wins the lead back when needed.
// Triples are planned alone and then take the weakest pairs as full houses. Natural straight flushes are tried first, at the top.
//
// The search is the shared decompose()'s idea (split off a play holding the lowest card, keep the cheapest) on rank counts, with a node
// budget, so the same hand always plans the same way.

import { rankOf, suitOf, faceOf } from '@card/shared/cards/ids.js';
import { ALL, isWild, levelKey, placeRank, BJ, RJ, sortCards, buckets } from '../rules/guandan.js';

const RUNS = [['straight', 5, 1, 9], ['tube', 3, 2, 11], ['plate', 2, 3, 12]];
const placesOf = (r) => (r === 12 ? [0, 13] : [r + 1]);
/** A triple's cost in the search, less what it saves when it takes a pair as a full house */
const TRIPLE_BONUS = 0.22;
export const bombCost = (cls) => -0.32 - 0.05 * cls;

/**
 * Control tables for one decision: how likely each play is to win the round, from the cards still unseen (`unseen`) and the most cards
 * an opponent holds (`oppMax`). Returns { single[k], pair[k], triple[k], run(type, p), bombsOut }.
 */
export function controlTables(unseen, level, oppMax = 27) {
  const byKey = new Array(16).fill(0);
  let wildsOut = 0;
  for (const c of unseen) {
    if (isWild(c, level)) { wildsOut++; byKey[13]++; } else byKey[levelKey(c, level)]++;
  }
  // Bombs the others might hold: ranks with four or more unseen (a wild makes a three a four)
  let bombsOut = 0;
  for (let k = 0; k < 14; k++) if (byKey[k] >= 4) bombsOut += byKey[k] >= 6 ? 0.8 : byKey[k] === 5 ? 0.45 : 0.18;
  if (byKey[14] === 2 && byKey[15] === 2) bombsOut += 0.3;
  const bombRisk = Math.min(0.45, bombsOut * 0.06);
  const single = [], pair = [], triple = [];
  let above = 0;
  for (let k = 15; k >= 0; k--) {
    single[k] = above === 0 ? 0.97 : (1 - bombRisk * 0.5) / (1 + 0.3 * above);
    above += byKey[k];
  }
  for (let k = 0; k < 16; k++) {
    let p = 0, t = 0;
    for (let j = k + 1; j < 16; j++) {
      const u = byKey[j] + (j < 14 && j !== 13 ? Math.min(1, wildsOut) * 0.5 : 0);
      if (u >= 2) p += u >= 4 ? 1 : u >= 3 ? 0.75 : 0.4;
      if (j < 14 && u >= 3) t += u >= 5 ? 1 : u >= 4 ? 0.6 : 0.25;
    }
    pair[k] = p === 0 ? 0.95 * (1 - bombRisk * 0.4) : (1 - bombRisk * 0.5) / (1 + 0.9 * p);
    triple[k] = t === 0 ? 0.93 * (1 - bombRisk * 0.4) : (1 - bombRisk * 0.5) / (1 + 1.2 * t);
  }
  const run = (type, p) => {
    const size = type === 'straight' ? 5 : 6;
    if (oppMax < size) return 0.9;
    const top = type === 'straight' ? 9 : type === 'tube' ? 11 : 12;
    const base = type === 'straight' ? 0.12 : type === 'tube' ? 0.18 : 0.3;
    return Math.min(0.9, (base + 0.62 * (p / top) ** 2) * (1 - bombRisk * 0.5));
  };
  // Few cards left out there: a set bigger than any opponent's hand can't be followed
  const cap = (ctl, n) => (oppMax < n ? Math.max(ctl, 0.9) : ctl);
  return { single, pair, triple, run, bombsOut, cap };
}

/** The cards the seat hasn't seen: not in its hand, not remembered as played */
export function unseenFor(hand, played) {
  const left = new Map();
  for (const c of [...hand, ...played]) left.set(c, (left.get(c) ?? 0) + 1);
  return ALL.filter((c) => { const k = left.get(c) ?? 0; if (k) { left.set(c, k - 1); return false; } return true; });
}

/**
 * A planner for one decision: plan(cards) → { cost, plays: [{ type, rank, n, id, ctl, cost, need: { counts, wilds, bj, rj } }] } for
 * the hand or any part of it, sharing one memo. opts: { unseen, oppMax, budget (search nodes per plan) }.
 */
export function makePlanner(level, { unseen = [], oppMax = 27, budget = 2500 } = {}) {
  const T = controlTables(unseen, level, oppMax);
  const memo = new Map();
  let nodes = 0;
  const costOf = (ctl) => Math.max(0.06, 1 - 0.92 * ctl);
  const keyOf = (c, w, bj, rj) => {
    let k = 0;
    for (let r = 0; r < 13; r++) k = k * 9 + c[r];
    return ((k * 3 + w) * 3 + bj) * 3 + rj;
  };
  const setPlay = (type, r, n, w) => {
    const k = r === level ? 13 : r;
    if (type === 'bomb') return { type, rank: k, n, w, id: `bomb${n}:${k}`, ctl: 1, cost: bombCost(n === 4 ? 0 : n === 5 ? 1 : n - 3), take: [[r, n - w]] };
    const ctl = T.cap(type === 'single' ? T.single[k] : type === 'pair' ? T.pair[k] : T.triple[k], n);
    const cost = costOf(ctl) - (type === 'triple' ? TRIPLE_BONUS : 0);
    return { type, rank: k, n, w, id: `${type}:${k}`, ctl, cost, take: [[r, n - w]] };
  };

  /** The cheapest split of what's left (counts c[13], wilds w, jokers bj rj): { cost, plays } */
  function best(c, w, bj, rj) {
    const key = keyOf(c, w, bj, rj);
    const known = memo.get(key);
    if (known) return known;
    let r = 0;
    while (r < 13 && !c[r]) r++;
    let result;
    if (r === 13) result = leftovers(w, bj, rj);
    else {
      result = null;
      const k = c[r];
      const tryPlay = (play) => {
        nodes++;
        for (const [rr, m] of play.take) c[rr] -= m;
        const rest = best(c, w - play.w, bj, rj);
        for (const [rr, m] of play.take) c[rr] += m;
        const total = rest.cost + play.cost;
        if (!result || total < result.cost - 1e-9) result = { cost: total, plays: [play, ...rest.plays] };
      };
      // Sets of all of this rank, with wilds to make them bigger
      if (k >= 4) {
        for (let x = 0; x <= Math.min(w, 10 - k); x++) tryPlay(setPlay('bomb', r, k + x, x));
        if (k >= 8) tryPlay({ ...setPlay('bomb', r, 4, 0) });
      } else {
        tryPlay(setPlay(k === 1 ? 'single' : k === 2 ? 'pair' : 'triple', r, k, 0));
        for (let x = 1; x <= w && k + x <= 5; x++) tryPlay(setPlay(k + x === 2 ? 'pair' : k + x === 3 ? 'triple' : 'bomb', r, k + x, x));
      }
      // Runs through this rank: straights, tubes, plates (the budget stops the search; the sets above are always tried)
      if (nodes < budget) {
        for (const [type, len, width, maxP] of RUNS) {
          for (const pos of placesOf(r)) {
            for (let p = Math.max(0, pos - len + 1); p <= Math.min(pos, maxP); p++) {
              let need = 0;
              const take = [];
              for (let i = p; i < p + len; i++) {
                const rr = i === 0 ? 12 : i - 1;
                // Only this rank and above (the ranks below are used up), and an A low counts as above
                if (rr < r && !(i === 0)) { need = 99; break; }
                const have = Math.min(width, c[rr]);
                need += width - have;
                if (have) take.push([rr, have]);
              }
              if (need > w || !take.length) continue;
              if (type === 'straight' && take.length + need !== 5) continue;
              const ctl = T.cap(T.run(type, p), len * width);
              tryPlay({ type, rank: p, n: len * width, w: need, id: `${type}:${p}`, ctl, cost: costOf(ctl), take });
            }
          }
        }
      }
    }
    memo.set(key, result);
    return result;
  }

  /** Wilds and jokers once the ranks are used up */
  function leftovers(w, bj, rj) {
    const plays = [];
    let cost = 0;
    const add = (p) => { plays.push(p); cost += p.cost; };
    if (bj === 2 && rj === 2) add({ type: 'jokers', rank: 0, n: 4, w: 0, id: 'jokers:0', ctl: 1, cost: bombCost(8) - 0.3, take: [], bj: 2, rj: 2 });
    else {
      if (rj === 2) add({ type: 'pair', rank: 15, n: 2, w: 0, id: 'pair:15', ctl: T.pair[15], cost: costOf(T.pair[15]), take: [], rj: 2 });
      else if (rj === 1) add({ type: 'single', rank: 15, n: 1, w: 0, id: 'single:15', ctl: T.single[15], cost: costOf(T.single[15]), take: [], rj: 1 });
      if (bj === 2) add({ type: 'pair', rank: 14, n: 2, w: 0, id: 'pair:14', ctl: T.pair[14], cost: costOf(T.pair[14]), take: [], bj: 2 });
      else if (bj === 1) add({ type: 'single', rank: 14, n: 1, w: 0, id: 'single:14', ctl: T.single[14], cost: costOf(T.single[14]), take: [], bj: 1 });
    }
    if (w === 2) add({ type: 'pair', rank: 13, n: 2, w: 2, id: 'pair:13', ctl: T.pair[13], cost: costOf(T.pair[13]), take: [] });
    else if (w === 1) add({ type: 'single', rank: 13, n: 1, w: 1, id: 'single:13', ctl: T.single[13], cost: costOf(T.single[13]), take: [] });
    return { cost, plays };
  }

  /** Triples take the weakest pairs as full houses (a strong pair stays a pair) */
  function merge(plays) {
    const triples = plays.filter((p) => p.type === 'triple').sort((a, b) => a.rank - b.rank);
    const pairs = plays.filter((p) => p.type === 'pair').sort((a, b) => a.ctl - b.ctl);
    const out = plays.filter((p) => p.type !== 'triple' && p.type !== 'pair');
    let cost = out.reduce((a, p) => a + p.cost, 0);
    for (const t of triples) {
      const tc = t.cost + TRIPLE_BONUS;
      const pr = pairs.length && pairs[0].ctl < 0.75 ? pairs.shift() : null;
      if (pr) {
        const fh = { type: 'fullhouse', rank: t.rank, n: 5, w: t.w + pr.w, id: `fullhouse:${t.rank}`, ctl: t.ctl, cost: tc, take: [...t.take, ...pr.take], bj: pr.bj ?? 0, rj: pr.rj ?? 0, parts: [t, pr] };
        out.push(fh);
        cost += tc;
      } else { out.push({ ...t, cost: tc }); cost += tc; }
    }
    for (const p of pairs) { out.push(p); cost += p.cost; }
    return { cost, plays: out };
  }

  /** Natural straight flushes (and ones a single wild completes) in a set of cards */
  function flushes(cards) {
    const out = [];
    const nat = cards.filter((c) => !isWild(c, level) && rankOf(c) >= 0);
    const w = cards.length - nat.length - cards.filter((c) => faceOf(c) >= 52).length;
    for (let s = 0; s < 4; s++) {
      const has = new Map();
      for (const c of nat) if (suitOf(c) === s && !has.has(rankOf(c))) has.set(rankOf(c), c);
      if (has.size < 4) continue;
      for (let p = 0; p <= 9; p++) {
        const got = [];
        for (let i = p; i < p + 5; i++) { const c = has.get(placeRank(i)); if (c !== undefined) got.push(c); }
        if (got.length === 5 || (got.length === 4 && w >= 1)) out.push({ cards: got, w: 5 - got.length, p });
      }
    }
    return out.slice(0, 4);
  }

  function countsOf(cards) {
    const c = new Array(13).fill(0);
    let w = 0, bj = 0, rj = 0;
    for (const x of cards) {
      if (isWild(x, level)) w++;
      else if (faceOf(x) === BJ) bj++;
      else if (faceOf(x) === RJ) rj++;
      else c[rankOf(x)]++;
    }
    return { c, w, bj, rj };
  }

  /** The best plan for a set of cards: with each natural straight flush taken out first, or none */
  function plan(cards) {
    const base = countsOf(cards);
    let bestPlan = merge(best(base.c, base.w, base.bj, base.rj).plays);
    for (const f of flushes(cards)) {
      if (f.w > base.w) continue;
      const c = base.c.slice();
      for (const x of f.cards) c[rankOf(x)]--;
      const rest = merge(best(c, base.w - f.w, base.bj, base.rj).plays);
      const sf = { type: 'sflush', rank: f.p, n: 5, w: f.w, id: `sflush:${f.p}`, ctl: 1, cost: bombCost(2), take: [], cards: f.cards };
      if (rest.cost + sf.cost < bestPlan.cost - 1e-9) bestPlan = { cost: rest.cost + sf.cost, plays: [sf, ...rest.plays] };
    }
    return bestPlan;
  }

  /** How likely a play (a combo from the rules) is to win the round */
  function ctl(combo) {
    if (combo.bomb) return 1;
    switch (combo.type) {
      case 'single': return T.cap(T.single[combo.rank], 1);
      case 'pair': return T.cap(T.pair[combo.rank], 2);
      case 'triple': case 'fullhouse': return T.cap(T.triple[combo.rank], combo.size);
      default: return T.cap(T.run(combo.type, combo.rank), combo.size);
    }
  }

  return { plan, ctl, tables: T, get nodes() { return nodes; }, level };
}

/**
 * The plan's plays as cards (for Group): bombs first, then straights and straight flushes, tubes, plates, full houses and triples,
 * pairs, singles; each from the hand's own cards.
 */
export function planGroups(hand, level, planner) {
  const p = planner.plan(hand);
  const { byRank, wilds, bj, rj } = buckets(hand, level);
  const pool = byRank.map((x) => x.slice());
  const wildPool = wilds.slice(), bjPool = bj.slice(), rjPool = rj.slice();
  const used = new Set();
  const groups = [];
  const order = { jokers: 0, bomb: 1, sflush: 2, straight: 3, tube: 4, plate: 5, fullhouse: 6, triple: 6, pair: 7, single: 8 };
  for (const play of p.plays.slice().sort((a, b) => (order[a.type] - order[b.type]) || (b.type === 'bomb' ? b.n - a.n : 0) || a.rank - b.rank)) {
    const cards = [];
    if (play.cards) {
      for (const c of play.cards) { const i = pool[rankOf(c)].indexOf(c); if (i >= 0) { pool[rankOf(c)].splice(i, 1); cards.push(c); } }
    } else {
      for (const [r, m] of play.take) cards.push(...pool[r].splice(-m, m));
    }
    for (let k = 0; k < play.w; k++) if (wildPool.length) cards.push(wildPool.shift());
    for (let k = 0; k < (play.bj ?? 0); k++) if (bjPool.length) cards.push(bjPool.shift());
    for (let k = 0; k < (play.rj ?? 0); k++) if (rjPool.length) cards.push(rjPool.shift());
    for (const c of cards) used.add(c);
    if (cards.length) groups.push(sortCards(cards, level));
  }
  const rest = hand.filter((c) => !used.has(c));
  if (rest.length) groups.push(sortCards(rest, level));
  return groups;
}
