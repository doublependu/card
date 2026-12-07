// The play strategies as plain functions of a view (what South can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots (its own simple natural bidding
// and plain card play), so a robot weakness can't hide behind it.
import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, COACH } from '@card/shared/bots/robots.js';
import { decide, legalFromView } from '../src/bots/decide.js';
import { legalCalls, isBid, levelOf, strainOf, makeBid, lastBid, sideOf, NT } from '../src/rules/auction.js';
import { hcp, lengths, isBalanced } from '../src/rules/points.js';

const S = suitOf, R = rankOf;

/** Every legal move from a view, for any phase */
export function movesFromView(v) {
  if (v.phase === 'auction') return legalCalls(v.auction, v.seat).map((call) => ({ type: 'call', seat: v.seat, call }));
  if (v.phase === 'announce') return [{ type: 'announce', seat: v.seat, points: hcp(v.hand) }];
  if (v.phase === 'choose') {
    const out = [];
    for (const game of [false, true]) for (let strain = 0; strain < 5; strain++) out.push({ type: 'contract', seat: v.seat, game, strain });
    return out;
  }
  return legalFromView(v);
}

// --- Solid's bidding: natural and simple ---

function solidCall(v) {
  const hand = v.hand;
  const pts = hcp(hand), len = lengths(hand);
  const legal = new Set(legalCalls(v.auction, v.seat));
  const ok = (c) => (legal.has(c) ? c : null);
  const ours = v.auction.filter((a) => sideOf(a.seat) === 0 && isBid(a.call));
  const pard = v.auction.filter((a) => a.seat === 2 && isBid(a.call));
  const mine = v.auction.filter((a) => a.seat === 0 && isBid(a.call));
  const longest = [3, 2, 1, 0].sort((a, b) => len[b] - len[a] || b - a)[0];
  const last = lastBid(v.auction);
  if (!ours.length && !last) {
    if (pts >= 15 && pts <= 17 && isBalanced(len)) return '1N';
    if (pts >= 22) return '2C';
    if (pts >= 12) return ok(makeBid(1, len[3] >= 5 ? 3 : len[2] >= 5 ? 2 : len[1] >= len[0] && len[1] >= 3 ? 1 : 0)) ?? 'P';
    return 'P';
  }
  if (!pard.length) {
    // They opened (or we haven't bid): overcall a good five-card suit, else pass
    if (!mine.length && pts >= 10 && len[longest] >= 5 && last) {
      for (let level = 1; level <= 2; level++) { const c = makeBid(level, longest); if (legal.has(c)) return c; }
    }
    if (mine.length && pts >= 16) {
      const c = [1, 2, 3].map((l) => makeBid(l, longest)).find((x) => legal.has(x));
      if (c && levelOf(c) <= 3) return c;
    }
    return 'P';
  }
  // Partner has bid: find a fit and a level from the points
  const pBid = pard[pard.length - 1].call;
  const pStrain = strainOf(pBid);
  const pPts = pBid === '1N' ? 16 : pBid === '2C' ? 23 : pard.length === 1 && !mine.length && v.auction.find((a) => a.seat === 2 && isBid(a.call)) === v.auction.filter((a) => isBid(a.call))[0] ? 13 : 9;
  const total = pts + pPts;
  let strain = NT;
  if (pStrain < 4 && len[pStrain] >= (pStrain >= 2 ? 3 : 4)) strain = pStrain;
  else if (len[longest] >= 6) strain = longest;
  else if (len[longest] >= 5 && longest >= 2 && !mine.length) strain = longest;
  const game = strain === NT ? 3 : strain >= 2 ? 4 : 5;
  const goal = total >= 33 ? 6 : total >= 25 ? game : total >= 22 ? Math.min(game - 1, 3) : total >= 19 ? 2 : 1;
  if (pBid === '2C' && !mine.length) return ok('2D') ?? 'P';
  const myLast = mine.length ? mine[mine.length - 1].call : null;
  if (last && sideOf(last.seat) === 0 && levelOf(last.call) >= goal && (strainOf(last.call) === strain || levelOf(last.call) >= game)) return 'P';
  for (let level = 1; level <= goal; level++) {
    const c = makeBid(level, strain);
    if (legal.has(c) && (level === goal || !myLast)) return c;
  }
  return 'P';
}

// --- Solid's card play: plain rules, its own code ---

function solidCard(v) {
  const moves = legalFromView(v);
  const cards = moves.map((m) => m.cards[0]);
  const trump = v.contract.strain === NT ? -1 : v.contract.strain;
  const played = new Set();
  v.tricks.forEach((t) => t.plays.forEach((p) => played.add(p.cards[0])));
  v.trick.forEach((p) => played.add(p.cards[0]));
  const mineAll = new Set([...v.hand, ...(v.dummyHand ?? [])]);
  const master = (c) => { for (let r = R(c) + 1; r <= 12; r++) { const x = r * 4 + S(c); if (!played.has(x) && !mineAll.has(x)) return false; } return true; };
  const low = (xs) => xs.slice().sort((a, b) => R(a) - R(b))[0];
  const high = (xs) => xs.slice().sort((a, b) => R(b) - R(a))[0];
  if (cards.length === 1) return cards[0];
  if (!v.trick.length) {
    const masters = cards.filter((c) => master(c) && (S(c) === trump || trump < 0 || v.tricks.length > 2));
    if (masters.length) return high(masters);
    const bySuit = [0, 1, 2, 3].map((s) => cards.filter((c) => S(c) === s && s !== trump));
    const longest = bySuit.sort((a, b) => b.length - a.length)[0];
    return longest.length ? low(longest) : low(cards);
  }
  const led = S(v.trick[0].cards[0]);
  const beats = (a, b) => (S(a) === S(b) ? R(a) > R(b) : S(a) === trump);
  let w = v.trick[0];
  for (const p of v.trick.slice(1)) if (beats(p.cards[0], w.cards[0])) w = p;
  const partnerWins = sideOf(w.seat) === sideOf(v.turn);
  const winners = cards.filter((c) => beats(c, w.cards[0])).sort((a, b) => R(a) - R(b));
  if (partnerWins && (v.trick.length === 3 || master(w.cards[0]))) return low(cards.filter((c) => S(c) !== trump).length ? cards.filter((c) => S(c) !== trump) : cards);
  if (winners.length && (v.trick.length >= 2 || master(winners[winners.length - 1]))) return v.trick.length === 3 ? winners[0] : (winners.find(master) ?? winners[winners.length - 1]);
  const follow = cards.filter((c) => S(c) === led);
  if (follow.length) return low(follow);
  const nonTrump = cards.filter((c) => S(c) !== trump);
  return low(nonTrump.length ? nonTrump : cards);
}

export const POLICIES = {
  /** The first legal move: passes every auction, plays the first card */
  novice(v) {
    return movesFromView(v)[0];
  },
  /** Natural bidding from points and fits, plain card play */
  solid(v) {
    if (v.phase === 'auction') return { type: 'call', seat: v.seat, call: solidCall(v) };
    if (v.phase === 'announce') return { type: 'announce', seat: v.seat, points: hcp(v.hand) };
    if (v.phase === 'choose') {
      const both = [...v.hand, ...(v.dummyHand ?? [])];
      const len = lengths(both);
      const fit = [3, 2, 1, 0].find((s) => len[s] >= 8);
      const strain = fit ?? NT;
      return { type: 'contract', seat: v.seat, strain, game: hcp(both) >= (strain === NT || strain >= 2 ? 25 : 28) };
    }
    return { type: 'play', seat: v.turn, cards: [solidCard(v)] };
  },
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    const m = decide(v, { level: { ...DIFFICULTIES.hard, search: 150 }, persona: COACH, seed: `learn-${v.tricks?.length ?? 0}-${v.auction?.length ?? 0}` });
    return m?.type === 'claim' ? m.fallback : m;
  }
};
