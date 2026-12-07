// The Bridge robots. They decide from the view only (what that seat may see; the declarer also decides for dummy). Pure: runs in the
// worker, the page and Node.
//   auction     Robot Standard (system.js): the first rule the hand fits, with the persona's appetite for bidding
//   MiniBridge  announce the points; as declarer, choose game or part score and the trumps from the two hands
//   card play   Easy and Normal: the rules of thumb (cardplay.js). Hard: the same until the hands are small enough, then it deals the
//               hidden cards many ways consistent with the bidding and the play so far, solves each deal double dummy (dds.js), and
//               plays the card that takes the most tricks on average. Its work is counted in solver nodes (DIFFICULTIES.hard.search
//               thousands), not milliseconds, so the same seed plays the same way however busy the computer is.
//   claims      declarer claims the rest when every card left is a winner; the table checks every claim with the solver
//   analysis    { kind: 'par' } solves the whole deal (the result card's double-dummy line), in its own worker

import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { rngFrom } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { choose as chooseCall, infer, evaluate } from './system.js';
import { chooseCard, knowledge, knownVoids } from './cardplay.js';
import { solve, moveValues, BUDGET, lastNodes } from './dds.js';
import { sideOf, NT } from '../rules/auction.js';
import { cardHcp, lengths, isBalanced } from '../rules/points.js';

export function decide(v, ctx = {}) {
  if (v.kind === 'par') {
    // A deal too deep for the budget: no result (the table then solves later in the play, when it's smaller)
    try {
      return { tricks: solve(v.position, { side: v.side, budget: v.budget ?? Infinity }) };
    } catch (e) {
      if (e === BUDGET) return { tricks: null };
      throw e;
    }
  }
  if (v.kind === 'claim') return { ok: checkClaim(v.position, v.side, v.tricks, v) };
  const rng = rngFrom(ctx.seed);
  const level = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const persona = ctx.persona ?? {};
  if (v.phase === 'auction') {
    const r = chooseCall(v.hand, v.auction, v.seat, { bidder: persona.bidder ?? 0.5, rng, mistakes: level.mistakes });
    return { type: 'call', seat: v.seat, call: r.call, reason: r.reason };
  }
  if (v.phase === 'announce') return { type: 'announce', seat: v.seat, points: v.hand.reduce((a, c) => a + cardHcp(c), 0) };
  if (v.phase === 'choose') return { type: 'contract', seat: v.seat, ...miniContract(v.hand, v.dummyHand ?? [], persona) };
  if (v.phase === 'play') return playMove(v, { level, persona, rng, seed: ctx.seed ?? '' });
  return null;
}

// --- MiniBridge: the declarer names the contract ---

/** Game or part score and the trumps, from declarer's hand and dummy's: { game, strain, reason } */
export function miniContract(hand, dummy, persona = {}) {
  const both = [...hand, ...dummy];
  const pts = both.reduce((a, c) => a + cardHcp(c), 0);
  const len = lengths(both);
  const mine = lengths(hand), his = lengths(dummy);
  // A fit: eight or more cards together, majors first
  let strain = NT;
  const fits = [3, 2, 1, 0].filter((s) => len[s] >= 8).sort((a, b) => (len[b] + (b >= 2 ? 1 : 0)) - (len[a] + (a >= 2 ? 1 : 0)));
  const balanced = isBalanced(mine) && isBalanced(his);
  if (fits.length && !(fits[0] < 2 && balanced)) strain = fits[0];
  // Shape counts with a fit: shortness in the hand with fewer trumps
  let extra = 0;
  if (strain !== NT) {
    const short = mine[strain] <= his[strain] ? mine : his;
    for (let s = 0; s < 4; s++) if (s !== strain) extra += short[s] === 0 ? 3 : short[s] === 1 ? 2 : short[s] === 2 ? 1 : 0;
  }
  const need = strain === NT || strain >= 2 ? 25 : 28;
  const lean = (persona.bidder ?? 0.5) > 0.7 ? 1 : (persona.bidder ?? 0.5) < 0.35 ? -1 : 0;
  const game = pts + extra + lean >= need;
  const what = strain === NT ? 'notrumps' : ['clubs', 'diamonds', 'hearts', 'spades'][strain];
  const reason = `${pts} points between the two hands${strain === NT ? ' and no eight-card fit' : `, ${len[strain]} ${what} together`}: ${game ? `enough for game (${need} or so)` : 'a part score is safer'} in ${what}.`;
  return { game, strain, reason };
}

// --- card play ---

function playMove(v, { level, persona, rng, seed }) {
  const k = knowledge(v, { level, seed });
  if (!k.legal.length) return null;
  // Declarer claims when everything left is a winner (and the trumps are out)
  if (k.declSide && !v.trick.length && level.mistakes < 0.2 && k.left <= 9) {
    const outTrumps = k.trump >= 0 ? k.unseen.filter((c) => suitOf(c) === k.trump).length : 0;
    // Every card in both hands a master (no card the defenders may hold beats it): whoever wins each trick leads another winner
    const allMasters = [...k.hand, ...(k.partnerHand ?? [])].every((c) => !k.unseen.some((x) => suitOf(x) === suitOf(c) && rankOf(x) > rankOf(c)));
    if (outTrumps === 0 && allMasters) {
      const fallback = chooseCard(v, { level, rng, seed });
      return { type: 'claim', seat: v.declarer, tricks: k.left, reason: 'Every card left is a winner: declarer claims the rest.', fallback: fallback && { type: 'play', seat: v.turn, cards: [fallback.card], reason: fallback.reason } };
    }
  }
  const base = chooseCard(v, { level, rng, seed });
  if (level.search > 0 && k.legal.length > 1) {
    const dd = sampleSolve(v, k, { budget: level.search * 1000, rng, prefer: base?.card });
    if (dd) return { type: 'play', seat: v.turn, cards: [dd.card], reason: dd.card === base?.card ? `${base.reason} ${dd.why}` : dd.why };
  }
  return base && { type: 'play', seat: v.turn, cards: [base.card], reason: base.reason, slip: base.slip };
}

/**
 * Deals of the cards this player can't see, consistent with what's known: each hidden hand's size, the suits a player has shown out of,
 * and (as far as possible) the points and lengths the auction showed. Returns [hands × 4] per deal.
 */
export function sampleDeals(v, k, count, rng, { tries = 60 } = {}) {
  const me = k.me;
  const visibleSeats = new Set([me]);
  if (k.declSide) { visibleSeats.add(v.declarer); visibleSeats.add(v.dummy); }
  else if (v.dummyHand) visibleSeats.add(v.dummy);
  const hidden = [0, 1, 2, 3].filter((s) => !visibleSeats.has(s));
  const known = [0, 1, 2, 3].map((s) => {
    if (s === v.seat) return v.hand.slice();
    if (s === v.dummy && v.dummyHand && v.seat !== v.dummy) return v.dummyHand.slice();
    return null;
  });
  // The pool: every card not in a visible hand and not played (Hard remembers every card; Normal's memory doesn't matter here)
  const played = new Set();
  v.tricks.forEach((t) => t.plays.forEach((p) => played.add(p.cards[0])));
  v.trick.forEach((p) => played.add(p.cards[0]));
  const seen = new Set([...played, ...known.flat().filter((c) => c !== null && c !== undefined)]);
  const pool = [];
  for (let c = 0; c < 52; c++) if (!seen.has(c)) pool.push(c);
  const counts = v.counts;
  const voids = knownVoids(v);
  const models = v.mode === 'bridge' ? infer(v.auction) : null;
  // What each hidden seat has already played, for the auction's ranges (which describe the original hand)
  const playedBy = [0, 1, 2, 3].map((s) => []);
  v.tricks.forEach((t) => t.plays.forEach((p) => playedBy[p.seat].push(p.cards[0])));
  v.trick.forEach((p) => playedBy[p.seat].push(p.cards[0]));
  const announced = v.mode === 'mini' ? v.announced : null;
  const fits = (seat, cards, strict) => {
    for (const c of cards) if (voids[seat].has(suitOf(c))) return false;
    if (!strict) return true;
    const full = [...cards, ...playedBy[seat]];
    const pts = full.reduce((a, c) => a + cardHcp(c), 0);
    if (announced && announced[seat] !== null && announced[seat] !== undefined) return pts === announced[seat];
    if (!models) return true;
    const m = models[seat];
    if (pts < m.hcp[0] - 1 || pts > m.hcp[1] + 1) return false;
    const len = lengths(full);
    for (let s = 0; s < 4; s++) if (len[s] < m.len[s][0] || len[s] > m.len[s][1]) return false;
    return true;
  };
  const out = [];
  let strict = true, attempts = 0, fails = 0;
  while (out.length < count && attempts < count * tries) {
    attempts++;
    // Cards a hidden seat can't hold go to the other one first
    const [a, b] = hidden;
    const toA = [], toB = [], free = [];
    for (const c of pool) {
      const s = suitOf(c);
      if (b !== undefined && voids[b].has(s)) toA.push(c);
      else if (voids[a].has(s)) toB.push(c);
      else free.push(c);
    }
    for (let i = free.length - 1; i > 0; i--) { const j = randomInt(rng, i + 1); [free[i], free[j]] = [free[j], free[i]]; }
    const needA = counts[a] - toA.length;
    if (needA < 0 || (b !== undefined && counts[b] - toB.length < 0)) { fails++; if (fails > 20) break; continue; }
    const handA = [...toA, ...free.slice(0, needA)], handB = [...toB, ...free.slice(needA)];
    if (!fits(a, handA, strict) || (b !== undefined && !fits(b, handB, strict))) {
      fails++;
      if (strict && fails > count * tries * 0.5) strict = false;
      continue;
    }
    const hands = known.map((h) => (h ? h.slice() : null));
    hands[a] = handA;
    if (b !== undefined) hands[b] = handB;
    out.push(hands);
  }
  return out;
}

/** Hard's card: the one that takes the most tricks over sampled deals, solved double dummy. null if the budget can't cover enough. */
export function sampleSolve(v, k, { budget, rng, prefer = null, minSamples = 6, maxSamples = 40 }) {
  const biggest = Math.max(...v.counts);
  // Too early: a deal this size costs more than the budget allows
  if (biggest > 10 || (biggest > 9 && budget < 600000)) return null;
  const deals = sampleDeals(v, k, maxSamples, rng);
  if (deals.length < minSamples) return null;
  const totals = new Map(k.legal.map((c) => [c, 0]));
  let used = 0, done = 0;
  const trump = v.contract.strain;
  const leader = v.trick.length ? v.trick[0].seat : v.turn;
  for (const hands of deals) {
    try {
      const vals = moveValues({ hands, trump, leader, trick: v.trick.map((p) => ({ seat: p.seat, card: p.cards[0] })) }, { budget: budget - used, cards: k.legal });
      used += lastNodes();
      for (const { card, tricks } of vals) totals.set(card, totals.get(card) + tricks);
      done++;
    } catch (e) {
      if (e !== BUDGET) throw e;
      break;
    }
    if (used >= budget) break;
  }
  if (done < minSamples) return null;
  let best = null, bestVal = -1;
  for (const c of k.legal) {
    const t = totals.get(c) + (c === prefer ? 0.25 : 0) - rankOf(c) * 0.001;
    if (t > bestVal) { bestVal = t; best = c; }
  }
  const avg = totals.get(best) / done;
  return { card: best, samples: done, avg, why: `Looking at ${done} ways the hidden cards could lie, this card takes the most tricks: ${avg.toFixed(1)} on average.` };
}

// --- claims ---

/**
 * Is a claim of `tricks` by `side` safe however the cards it can't see lie? Every lie of the other side's cards (consistent with the
 * suits they've shown out of) is solved, all of them when there are few, else a sample; the claim holds if the worst still gives the tricks.
 */
export function checkClaim(position, side, tricks, { voids = null, limit = 160, budget = 4000000 } = {}) {
  const defenders = [0, 1, 2, 3].filter((s) => (s & 1) !== side);
  const [a, b] = defenders;
  const pool = [...position.hands[a], ...position.hands[b]];
  const na = position.hands[a].length;
  const vs = voids ?? [[], [], [], []];
  const okFor = (seat, cards) => cards.every((c) => !vs[seat].includes(suitOf(c)));
  const lies = [];
  const total = binom(pool.length, na);
  const rng = rngFrom(`claim-${pool.join(',')}`);
  if (total <= limit) {
    combos(pool, na, (pick) => lies.push(pick));
  } else {
    lies.push(position.hands[a].slice());
    for (let i = 0; i < limit; i++) {
      const p = pool.slice();
      for (let j = p.length - 1; j > 0; j--) { const r = randomInt(rng, j + 1); [p[j], p[r]] = [p[r], p[j]]; }
      lies.push(p.slice(0, na));
    }
  }
  let used = 0;
  for (const pick of lies) {
    const set = new Set(pick);
    const other = pool.filter((c) => !set.has(c));
    if (!okFor(a, pick) || !okFor(b, other)) continue;
    const hands = position.hands.map((h) => h.slice());
    hands[a] = pick;
    hands[b] = other;
    try {
      const t = solve({ ...position, hands }, { side, budget: budget - used });
      used += lastNodes();
      if (t < tricks) return false;
    } catch (e) {
      if (e === BUDGET) return false;
      throw e;
    }
  }
  return true;
}

function binom(n, k) {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

function combos(pool, k, fn, start = 0, acc = []) {
  if (acc.length === k) { fn(acc.slice()); return; }
  for (let i = start; i <= pool.length - (k - acc.length); i++) {
    acc.push(pool[i]);
    combos(pool, k, fn, i + 1, acc);
    acc.pop();
  }
}

/** The legal moves from a view (the same as the rules' legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over) return [];
  if (v.phase === 'play') {
    const k = knowledge(v, {});
    return k.legal.map((c) => ({ type: 'play', seat: v.turn, cards: [c] }));
  }
  return [];
}

export { evaluate };
