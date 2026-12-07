// Shengji's plays: singles, pairs, tractors and throws, how to follow them, which play wins a trick, and the throw's check. Pure: runs
// in Node, the robots' worker and the page. This is the richer follow rule over the trick loop (the shared tricks.js plays one-card
// tricks, and checks a move against a list of every legal play, which Shengji can't list: see Shared requests in ai/next_0/shengji.md).
//
// Pagat's rules (pagat.com/kt5/tractor.html):
//   Lead a single, a pair (two identical cards), a tractor (two or more pairs with consecutive keys, in one suit or in trumps), or a throw:
//   any mix of these in one suit (or in trumps), allowed only if no other player could beat any part of it with higher cards of that suit.
//   Follow with the same number of cards: as many of the suit led as you have (trumps count as one suit), and as many pairs of it as the
//   lead has pairs, if you hold them (for a tractor, pairs need not be consecutive). Fill with any cards.
//   A single is beaten by a higher card of the suit led or any trump; a pair only by a higher pair; a tractor only by a higher tractor of
//   the same length. A throw is beaten only by a player void in its suit who plays all trumps with at least as many pairs as it had (the
//   highest pair wins, or the highest card when it had none). Among equal cards the first played wins.

import { faceOf } from '@card/shared/cards/ids.js';
import { TRUMP, classOf, keyOf, cardsText, className, byKey, pointsOf } from './cards.js';

/** Identical pairs in `cards`: [[a, b], …] (two packs: at most one pair of a face) */
export function pairsOf(cards) {
  const byFace = new Map();
  for (const c of cards) {
    const f = faceOf(c);
    if (byFace.has(f)) byFace.get(f).push(c); else byFace.set(f, [c]);
  }
  const out = [];
  for (const cs of byFace.values()) if (cs.length >= 2) out.push([cs[0], cs[1]]);
  return out;
}

/** The longest run of consecutive keys among pairs [{ key }] (one pair a key) */
function longestRun(pairs) {
  const byKey = new Map();
  for (const p of pairs) if (!byKey.has(p.key)) byKey.set(p.key, p);
  const keys = [...byKey.keys()].sort((a, b) => a - b);
  let best = [], cur = [];
  for (const k of keys) {
    if (cur.length && k === cur[cur.length - 1].key + 1) cur.push(byKey.get(k)); else cur = [byKey.get(k)];
    if (cur.length >= best.length) best = cur.slice();
  }
  return best;
}

/**
 * The parts of a set of cards from one class: tractors (longest first), the other pairs, and singles. Each part: { cards, key (its top),
 * size: 'tractor' | 'pair' | 'single', length (pairs in a tractor) }.
 */
export function structure(cards, ctx) {
  const pairs = pairsOf(cards).map((p) => ({ cards: p, key: keyOf(p[0], ctx), size: 'pair', length: 1 }));
  const paired = new Set(pairs.flatMap((p) => p.cards));
  const singles = cards.filter((c) => !paired.has(c)).map((c) => ({ cards: [c], key: keyOf(c, ctx), size: 'single', length: 0 }));
  const tractors = [];
  let pool = pairs.slice();
  for (;;) {
    const run = longestRun(pool);
    if (run.length < 2) break;
    tractors.push({ cards: run.flatMap((p) => p.cards), key: run[run.length - 1].key, size: 'tractor', length: run.length, low: run[0].key });
    pool = pool.filter((p) => !run.includes(p));
  }
  return { tractors, pairs: pool, singles, pairCount: pairs.length };
}

/** The parts of a structure, biggest first */
export const partsOf = (st) => [...st.tractors, ...st.pairs, ...st.singles];

/**
 * What a set of cards is as a lead: { kind: 'single' | 'pair' | 'tractor' | 'throw' | 'mixed', cls, n, key, length, pairs, st }.
 * `pairs` is how many pairs it holds (a tractor of three pairs holds 3), which is what a follower must match.
 */
export function classify(cards, ctx) {
  if (!cards?.length) return null;
  const cls = classOf(cards[0], ctx);
  const n = cards.length;
  if (cards.some((c) => classOf(c, ctx) !== cls)) return { kind: 'mixed', cls: -1, n, pairs: 0 };
  const st = structure(cards, ctx);
  const top = Math.max(...cards.map((c) => keyOf(c, ctx)));
  if (n === 1) return { kind: 'single', cls, n, key: top, pairs: 0, st };
  if (n === 2 && st.pairCount === 1) return { kind: 'pair', cls, n, key: st.pairs[0].key, pairs: 1, st };
  if (st.tractors.length === 1 && st.tractors[0].cards.length === n) return { kind: 'tractor', cls, n, key: st.tractors[0].key, length: st.tractors[0].length, pairs: st.pairCount, st };
  return { kind: 'throw', cls, n, key: top, pairs: st.pairCount, st };
}

/** 'Tractor, ♠ 7-7-8-8' */
export function describe(cards, ctx) {
  const c = classify(cards, ctx);
  if (!c) return '';
  const text = cardsText(cards, ctx);
  if (c.kind === 'single') return `Single, ${text}`;
  if (c.kind === 'pair') return `Pair, ${text}`;
  if (c.kind === 'tractor') return `Tractor, ${text}`;
  if (c.kind === 'throw') return `Throw, ${text}`;
  return text;
}

/** 'a pair', 'a tractor of 3 pairs' */
export function kindWords(lead) {
  if (lead.kind === 'single') return 'a single';
  if (lead.kind === 'pair') return 'a pair';
  if (lead.kind === 'tractor') return lead.length === 2 ? 'a tractor' : `a tractor of ${lead.length} pairs`;
  return `a throw of ${lead.n} cards`;
}

/** What a follower owes a lead from `hand`: { cls, n, suit: cards of the class held, need: how many of them, pairNeed } */
export function followNeeds(hand, lead, ctx) {
  const suit = hand.filter((c) => classOf(c, ctx) === lead.cls);
  const need = Math.min(lead.n, suit.length);
  const pairNeed = suit.length >= lead.n ? Math.min(lead.pairs, pairsOf(suit).length) : 0;
  return { cls: lead.cls, n: lead.n, suit, need, pairNeed };
}

/** Why `cards` can't follow `lead` from `hand` (before playing), or null */
export function followError(hand, lead, cards, ctx) {
  const n = lead.n;
  if (cards.length !== n) return `Play ${n} card${n === 1 ? '' : 's'}: ${kindWords(lead)} was led.`;
  const f = followNeeds(hand, lead, ctx);
  const played = cards.filter((c) => classOf(c, ctx) === lead.cls);
  const name = className(lead.cls);
  if (played.length < f.need) {
    return f.suit.length >= n ? `Follow suit: play ${n === 1 ? 'one of your' : `${n} of your`} ${name}.` : `Play all your ${name} first (you have ${f.suit.length}).`;
  }
  if (pairsOf(played).length < f.pairNeed) {
    return f.pairNeed === 1 ? `Follow the pair with a pair of ${name}: you have one.` : `Follow with ${f.pairNeed} pairs of ${name}: you have them.`;
  }
  return null;
}

/** Which cards of `hand` can be part of some legal follow (the rest are dimmed) */
export function followable(hand, lead, ctx) {
  const f = followNeeds(hand, lead, ctx);
  if (f.suit.length < f.n) return hand.slice();
  if (f.need - 2 * f.pairNeed >= 1) return f.suit.slice();
  const paired = new Set(pairsOf(f.suit).flat());
  return f.suit.filter((c) => paired.has(c));
}

/**
 * How strongly a play competes for the trick: null if it can't win, else { tier (1 for trumping a plain-suit lead), key }. The lead
 * itself has tier 0.
 */
export function power(cards, lead, ctx, isLead = false) {
  if (isLead) return { tier: 0, key: lead.kind === 'throw' ? 0 : lead.key };
  const c = classify(cards, ctx);
  if (!c || c.kind === 'mixed') return null;
  const tier = c.cls === lead.cls ? 0 : c.cls === TRUMP ? 1 : -1;
  if (tier < 0) return null;
  if (lead.kind === 'single') return { tier, key: c.key };
  if (lead.kind === 'pair') return c.kind === 'pair' ? { tier, key: c.key } : null;
  if (lead.kind === 'tractor') return c.kind === 'tractor' && c.length === lead.length ? { tier, key: c.key } : null;
  // A throw: only trumps over a plain suit, with as many pairs; the highest pair (or card) decides
  if (tier !== 1 || c.pairs < lead.pairs) return null;
  const key = lead.pairs > 0 ? Math.max(...c.st.tractors.map((t) => t.key), ...c.st.pairs.map((p) => p.key)) : c.key;
  return { tier, key };
}

const above = (a, b) => a.tier > b.tier || (a.tier === b.tier && a.key > b.key);

/** The seat winning a trick so far: trick = [{ seat, cards }] in play order */
export function winningPlay(trick, ctx) {
  const lead = classify(trick[0].cards, ctx);
  let best = trick[0], bestP = power(trick[0].cards, lead, ctx, true);
  for (const p of trick.slice(1)) {
    const pw = power(p.cards, lead, ctx);
    if (pw && above(pw, bestP)) { best = p; bestP = pw; }
  }
  return { seat: best.seat, play: best, power: bestP, lead };
}
export const trickWinner = (trick, ctx) => winningPlay(trick, ctx).seat;

/** Would `cards` (following) beat the trick's best so far? */
export function beats(cards, trick, ctx) {
  const w = winningPlay(trick, ctx);
  const pw = power(cards, w.lead, ctx);
  return !!pw && above(pw, w.power);
}

// --- the throw's check ---

/** Pair keys held in a class: a sorted list (with repeats for equal level pairs) */
function pairKeys(cards, ctx) {
  return pairsOf(cards).map((p) => keyOf(p[0], ctx)).sort((a, b) => a - b);
}

/** Does `hand` hold something of class `cls` that beats the part `part` (a single, pair or tractor)? */
export function canBeatPart(hand, part, cls, ctx) {
  const suit = hand.filter((c) => classOf(c, ctx) === cls);
  if (part.size === 'single') return suit.some((c) => keyOf(c, ctx) > part.key);
  const keys = pairKeys(suit, ctx);
  if (part.size === 'pair') return keys.some((k) => k > part.key);
  const set = new Set(keys);
  for (const top of set) {
    if (top <= part.key) continue;
    let ok = true;
    for (let k = top - part.length + 1; k <= top; k++) if (!set.has(k)) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

/**
 * Checks a throw against the other players' hands: null if it stands, else { part (what must be led instead: the smallest part someone
 * can beat), by (the first seat found that could beat it) }. others: [{ seat, hand }].
 */
export function throwCheck(cards, ctx, others) {
  const lead = classify(cards, ctx);
  if (!lead || lead.kind !== 'throw') return null;
  const found = [];
  for (const part of partsOf(lead.st)) {
    const o = others.find((x) => canBeatPart(x.hand, part, lead.cls, ctx));
    if (o) found.push({ part, by: o.seat });
  }
  if (!found.length) return null;
  found.sort((a, b) => a.part.cards.length - b.part.cards.length || a.part.key - b.part.key);
  return found[0];
}

// --- listing plays (robots, hints, tests) ---

/** Cards of each class in a hand: Map(cls → cards, low to high) */
export function byClass(hand, ctx) {
  const m = new Map();
  for (const c of hand.slice().sort(byKey(ctx))) {
    const k = classOf(c, ctx);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(c);
  }
  return m;
}

/** Every tractor in one class's cards: each run of consecutive pairs, and every shorter run inside it */
export function tractorsIn(cards, ctx) {
  const pairs = pairsOf(cards).map((p) => ({ cards: p, key: keyOf(p[0], ctx) })).sort((a, b) => a.key - b.key);
  const out = [];
  // Runs over keys; equal keys (level pairs of different suits) give alternative runs
  const byK = new Map();
  for (const p of pairs) { if (!byK.has(p.key)) byK.set(p.key, []); byK.get(p.key).push(p); }
  const keys = [...byK.keys()].sort((a, b) => a - b);
  for (let i = 0; i < keys.length; i++) {
    const walk = (j, chosen) => {
      if (chosen.length >= 2) out.push({ cards: chosen.flatMap((p) => p.cards), key: chosen[chosen.length - 1].key, length: chosen.length });
      if (j >= keys.length || keys[j] !== keys[j - 1] + 1 || out.length > 200) return;
      for (const p of byK.get(keys[j])) walk(j + 1, [...chosen, p]);
    };
    for (const p of byK.get(keys[i])) walk(i + 1, [p]);
  }
  return out;
}

/** Leads a hand could make that aren't throws: every single (one per face), pair and tractor */
export function simpleLeads(hand, ctx) {
  const out = [];
  const seen = new Set();
  for (const c of hand.slice().sort(byKey(ctx))) { if (seen.has(faceOf(c))) continue; seen.add(faceOf(c)); out.push([c]); }
  for (const p of pairsOf(hand)) out.push(p);
  for (const cards of byClass(hand, ctx).values()) for (const t of tractorsIn(cards, ctx)) out.push(t.cards);
  return out;
}

/**
 * A spread of legal follows for `lead` from `hand` (not every one: there can be millions): the cheapest, the dearest, ones loaded with
 * points, ones that win if any do. Each is an array of cards. `trick` lets it look for winners.
 */
export function followChoices(hand, lead, ctx, trick = null) {
  const f = followNeeds(hand, lead, ctx);
  const n = lead.n;
  const out = [];
  const key = (c) => keyOf(c, ctx);
  const low = (cards) => cards.slice().sort((a, b) => pointsOf(a) - pointsOf(b) || key(a) - key(b));
  const high = (cards) => cards.slice().sort((a, b) => key(b) - key(a));
  const loaded = (cards) => cards.slice().sort((a, b) => pointsOf(b) - pointsOf(a) || key(a) - key(b));
  const add = (cards) => { if (cards.length === n && !out.some((o) => sameSet(o, cards))) out.push(cards); };
  const others = hand.filter((c) => classOf(c, ctx) !== lead.cls);
  if (f.suit.length < n) {
    // All the suit, then fillers: low, loaded with points, trumps (when void of a plain suit: trumping in), high
    const rest = n - f.suit.length;
    for (const order of [low, loaded, high]) add([...f.suit, ...order(others).slice(0, rest)]);
    if (lead.cls !== TRUMP && !f.suit.length) {
      const trumps = hand.filter((c) => classOf(c, ctx) === TRUMP);
      if (trumps.length >= n) {
        for (const pick of trumpPlays(trumps, lead, ctx)) add(pick);
      }
    }
    return out;
  }
  // Enough of the suit: pairs first as owed, then singles
  const pairs = pairsOf(f.suit).sort((a, b) => key(a[0]) - key(b[0]));
  const fill = (chosenPairs, order) => {
    const used = new Set(chosenPairs.flat());
    const rest = order(f.suit.filter((c) => !used.has(c)));
    // Keep other pairs whole when filling with singles, where possible
    const paired = new Set(pairs.flat());
    const singlesFirst = [...rest.filter((c) => !paired.has(c)), ...rest.filter((c) => paired.has(c))];
    return [...chosenPairs.flat(), ...singlesFirst.slice(0, n - chosenPairs.length * 2)];
  };
  const pn = f.pairNeed;
  const pairSets = [pairs.slice(0, pn), pairs.slice(-pn || pairs.length), pairs.slice().sort((a, b) => pointsOf(b[0]) - pointsOf(a[0])).slice(0, pn)];
  if (lead.kind === 'tractor' || (lead.kind === 'throw' && lead.st.tractors.length)) {
    for (const t of tractorsIn(f.suit, ctx)) if (t.length * 2 <= n && t.length <= pn) pairSets.push(pairsOf(t.cards).slice(0, pn).concat(pairs.filter((p) => !t.cards.includes(p[0])).slice(0, pn - t.length)));
  }
  for (const ps of pairSets) {
    const chosen = pn ? ps.slice(0, pn) : [];
    for (const order of [low, loaded, high]) add(fill(chosen, order));
  }
  // Winners: a higher single, pair or tractor of the suit
  if (trick && lead.kind !== 'throw') {
    for (const cand of simpleLeads(f.suit, ctx)) {
      if (cand.length !== n) continue;
      if (!followError(hand, lead, cand, ctx) && beats(cand, trick, ctx)) add(cand);
    }
  }
  return out;
}

/** Trump plays shaped to beat a plain-suit lead, for a player void in it: cheapest first */
function trumpPlays(trumps, lead, ctx) {
  const n = lead.n;
  const key = (c) => keyOf(c, ctx);
  const out = [];
  const sorted = trumps.slice().sort((a, b) => key(a) - key(b));
  const pairs = pairsOf(trumps).sort((a, b) => key(a[0]) - key(b[0]));
  if (lead.kind === 'single') {
    out.push([sorted[0]], [sorted[sorted.length - 1]]);
    const pointy = sorted.filter((c) => pointsOf(c) > 0);
    if (pointy.length) out.push([pointy[0]]);
    return out;
  }
  if (lead.kind === 'pair') return pairs.length ? [pairs[0], pairs[pairs.length - 1]] : [];
  if (lead.kind === 'tractor') return tractorsIn(trumps, ctx).filter((t) => t.length === lead.length).map((t) => t.cards).slice(0, 3);
  // A throw: as many pairs as it had, then the lowest singles
  if (pairs.length < lead.pairs) return [];
  const chosen = pairs.slice(0, lead.pairs).flat();
  const rest = sorted.filter((c) => !chosen.includes(c)).slice(0, n - chosen.length);
  return [[...chosen, ...rest]];
}

export function sameSet(a, b) {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((c) => s.has(c));
}
