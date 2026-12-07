// The play strategies as plain functions of a view (what seat 0 can see), for the headless balance runs. The browser strategies in
// strategies.mjs make the same choices through the interface. Solid is written apart from the robots (no odds, no search, no shared
// scoring code), so a robot weakness can't hide: a careful club player's rules of thumb, counting which top cards are still out.
import { decide } from '../src/bots/decide.js';
import { declareOptions, declarationOf, buryChoices, ctxOf, teamOf, KITTY } from '../src/rules/shengji.js';
import { isTrump, keyOf, pointsOf, pointsIn, classOf, TRUMP } from '../src/rules/cards.js';
import { classify, followChoices, simpleLeads, winningPlay, pairsOf } from '../src/rules/combos.js';
import { rankOf, suitOf, packs } from '@card/shared/cards/ids.js';
import { COACH } from '@card/shared/bots/robots.js';

const ALL_CARDS = packs(2, { jokers: true });

const keySum = (cards, ctx) => cards.reduce((a, c) => a + keyOf(c, ctx), 0);
const optionsFor = (v) => declareOptions({ phase: 'deal', declarations: v.declarations, hands: { [v.seat]: v.hand }, level: v.level }, v.seat);

/** Solid declares a suit it's long in (counting its jokers and level cards a little), and overrules opponents with a pair */
function solidDeclare(v) {
  const opts = optionsFor(v);
  if (!opts.length) return null;
  const hand = v.hand;
  const cur = v.declarations[v.declarations.length - 1] ?? null;
  if (cur && teamOf(cur.seat) === teamOf(v.seat)) return null;
  const extra = hand.filter((c) => rankOf(c) === v.level || rankOf(c) < 0).length * 0.5;
  let best = null, bestLen = -1;
  for (const cards of opts) {
    const d = declarationOf(cards, v.level);
    if (d.kind === 'jokers') continue;
    const len = hand.filter((c) => suitOf(c) === d.suit && rankOf(c) !== v.level).length + extra;
    if (len > bestLen) { bestLen = len; best = cards; }
  }
  if (!best) return null;
  const need = hand.length / 4 + (cur ? 2 : 1) - (hand.length >= 22 ? 1 : 0);
  return hand.length >= 6 && bestLen >= need ? { type: 'declare', seat: v.seat, cards: best } : null;
}

/** Solid buries low cards from its short suits, and keeps points and trumps */
function solidBury(v) {
  const ctx = ctxOf(v);
  const len = new Map();
  for (const c of v.hand) if (!isTrump(c, ctx)) len.set(suitOf(c), (len.get(suitOf(c)) ?? 0) + 1);
  const cost = (c) => (isTrump(c, ctx) ? 200 + keyOf(c, ctx) : (pointsOf(c) ? 50 : 0) + (keyOf(c, ctx) >= 11 ? 30 : 0) + len.get(suitOf(c)) * 2 + keyOf(c, ctx));
  return { type: 'bury', seat: v.seat, cards: v.hand.slice().sort((a, b) => cost(a) - cost(b)).slice(0, KITTY) };
}

/** How many copies of each key of a class are still out (not played, not in this hand), as a player keeping count would know */
function outstanding(v, ctx, cls) {
  const out = new Map();
  const seen = [...v.hand, ...v.tricks.flatMap((t) => t.plays.flatMap((p) => p.cards)), ...v.trick.flatMap((p) => p.cards), ...(v.buried ?? [])];
  for (const c of ALL_CARDS) if (classOf(c, ctx) === cls) out.set(keyOf(c, ctx), (out.get(keyOf(c, ctx)) ?? 0) + 1);
  for (const c of seen) if (classOf(c, ctx) === cls) out.set(keyOf(c, ctx), out.get(keyOf(c, ctx)) - 1);
  return out;
}

/** This hand's cards of a class that nobody else can beat: singles above every card still out, pairs above every pair still out */
function sureCards(v, ctx, cls) {
  const out = outstanding(v, ctx, cls);
  const mine = v.hand.filter((c) => classOf(c, ctx) === cls);
  const topSingle = Math.max(-1, ...[...out].filter(([, n]) => n > 0).map(([k]) => k));
  const topPair = Math.max(-1, ...[...out].filter(([, n]) => n > 1).map(([k]) => k));
  const pairs = pairsOf(mine).filter((p) => keyOf(p[0], ctx) >= topPair);
  const paired = new Set(pairs.flat());
  const singles = mine.filter((c) => !paired.has(c) && keyOf(c, ctx) >= topSingle);
  return [...pairs.flat(), ...singles];
}

function solidLead(v, ctx) {
  const hand = v.hand;
  const leads = simpleLeads(hand, ctx);
  // Top cards nobody can beat, all of a suit at once (a throw when there are several): they win unless someone trumps them
  let sure = null;
  for (const cls of [0, 1, 2, 3]) {
    const cards = sureCards(v, ctx, cls);
    if (cards.length && (!sure || cards.length > sure.length)) sure = cards;
  }
  if (sure) return sure;
  const trumps = hand.filter((c) => isTrump(c, ctx));
  const declarer = teamOf(v.seat) === teamOf(v.starter);
  // Declarers long in trumps draw the defenders' trumps: top trumps nobody can beat, a pair, else a low trump
  if (declarer && trumps.length >= hand.length * 0.4) {
    const top = sureCards(v, ctx, TRUMP);
    if (top.length) return top;
    const pair = pairsOf(trumps).sort((a, b) => keyOf(b[0], ctx) - keyOf(a[0], ctx))[0];
    if (pair) return pair;
    return [trumps.slice().sort((a, b) => keyOf(a, ctx) - keyOf(b, ctx))[0]];
  }
  // Otherwise a pair (the others must follow it with pairs), else a low card without points from the shortest plain suit
  const pair = leads.filter((cards) => cards.length === 2 && classOf(cards[0], ctx) !== TRUMP && !pointsIn(cards)).sort((a, b) => keyOf(b[0], ctx) - keyOf(a[0], ctx))[0];
  if (pair) return pair;
  const singles = hand.filter((c) => !isTrump(c, ctx) && !pointsOf(c));
  if (singles.length) {
    const len = (c) => hand.filter((x) => !isTrump(x, ctx) && suitOf(x) === suitOf(c)).length;
    return [singles.sort((a, b) => len(a) - len(b) || keyOf(a, ctx) - keyOf(b, ctx))[0]];
  }
  return leads[0];
}

function solidFollow(v, ctx) {
  const lead = classify(v.trick[0].cards, ctx);
  const cands = followChoices(v.hand, lead, ctx, v.trick);
  const me = v.seat;
  const w = winningPlay(v.trick, ctx);
  const last = v.trick.length === 3;
  const atStake = pointsIn(v.trick.flatMap((p) => p.cards));
  const partnerWins = teamOf(w.seat) === teamOf(me);
  // Partner's play can't be beaten: above every card still out in its class (or a trump on a plain suit)
  const wcls = classOf(w.play.cards[0], ctx);
  const sure = (lead.cls !== TRUMP && wcls === TRUMP) || w.play.cards.every((c) => sureCards({ ...v, hand: w.play.cards, buried: [...(v.buried ?? []), ...v.hand] }, ctx, wcls).includes(c));
  const paired = new Set(pairsOf(v.hand).flat());
  const breaks = (cards) => cards.filter((c) => paired.has(c) && !cards.includes(v.hand.find((x) => x !== c && x % 54 === c % 54))).length;
  const cheap = (a, b) => pointsIn(a) - pointsIn(b) || breaks(a) - breaks(b) || keySum(a, ctx) - keySum(b, ctx);
  if (partnerWins && (last || sure)) {
    // Partner has it: give points
    return cands.slice().sort((a, b) => pointsIn(b) - pointsIn(a) || breaks(a) - breaks(b) || keySum(a, ctx) - keySum(b, ctx))[0];
  }
  const winners = cands.filter((cards) => winningPlay([...v.trick, { seat: me, cards }], ctx).seat === me);
  if (winners.length && !partnerWins) {
    const best = winners.slice().sort((a, b) => keySum(a, ctx) - keySum(b, ctx))[0];
    const usesTrump = best.some((c) => isTrump(c, ctx)) && lead.cls !== TRUMP;
    if (last || atStake + pointsIn(best) >= 10 || !usesTrump) return best;
  }
  return cands.slice().sort(cheap)[0];
}

/** Solid's choice: a plain player's rules of thumb */
export function solidChoice(v) {
  if (v.phase === 'deal') return solidDeclare(v);
  if (v.phase === 'bury') return solidBury(v);
  const ctx = ctxOf(v);
  const cards = v.trick.length ? solidFollow(v, ctx) : solidLead(v, ctx);
  return { type: 'play', seat: v.seat, cards };
}

export const POLICIES = {
  /** The first choice there is: declares at the first chance, buries the lowest plain cards, plays the first legal play */
  novice(v) {
    if (v.phase === 'deal') { const o = optionsFor(v); return o.length && !v.declarations.length ? { type: 'declare', seat: v.seat, cards: o[0] } : null; }
    const ctx = ctxOf(v);
    if (v.phase === 'bury') return { type: 'bury', seat: v.seat, cards: buryChoices(v.hand, ctx)[0] };
    const cards = v.trick.length ? followChoices(v.hand, classify(v.trick[0].cards, ctx), ctx, v.trick)[0] : simpleLeads(v.hand, ctx)[0];
    return { type: 'play', seat: v.seat, cards };
  },
  solid: solidChoice,
  /** Follows Pip's hints: the coach's choice */
  learner(v) {
    return decide(v, { level: { mistakes: 0, memory: 1, search: 0 }, persona: COACH, seed: `learn-${v.tricks.length}-${v.hand.length}-${v.dealt}` });
  }
};
