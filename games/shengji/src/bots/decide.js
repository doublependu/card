// The Shengji robots. They decide from the view only (what that seat may see). Pure: runs in the worker, the page and Node.
//
// Declaring: a robot shows a level card when the suit looks long enough for the cards dealt so far (sooner the bolder a bidder it is),
//   overrules with a pair when its suit is better than what's declared, and shows a pair of jokers for no trumps with a hand of high
//   cards and no long suit.
// Burying: never trumps; voids short plain suits; keeps pairs, aces and kings; buries points only when it holds trumps enough to win
//   the last trick.
// Playing: every candidate play is scored by how likely its side is to win the trick (from the cards still out, the voids shown and
//   who plays after it) times the points at stake, less what the cards spent would be worth later. So robots feed points to a trick
//   their partner is winning, trump in when void and points are at stake, keep jokers and top trumps for tricks that matter, keep pairs
//   for following pairs, and lead their top cards (as a throw when several are sure) before the others can trump them.
// Easy forgets most of the cards played and slips; Normal remembers most; Hard remembers all and, late in the hand, plays each of its
// best few candidates out over random deals of the unseen cards (counted in iterations, so a seed always plays the same way).

import { faceOf, rankOf, suitOf, packs } from '@card/shared/cards/ids.js';
import { rngFrom } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { without } from '@card/shared/rules/combos.js';
import { TRUMP, classOf, keyOf, pointsOf, pointsIn, isTrump, className, cardsText } from '../rules/cards.js';
import {
  classify, followChoices, simpleLeads, pairsOf, structure, partsOf, winningPlay, power, beats, throwCheck, byClass, describe,
  followError, tractorsIn, followNeeds
} from '../rules/combos.js';
import { declarationOf, declareOptions, teamOf, partnerOf, KITTY } from '../rules/shengji.js';

const ALL = packs(2, { jokers: true });
const U = (rng) => rng() / 4294967296;
const ctxOf = (v) => ({ level: v.level, trump: v.trump ?? -1 });

// --- what a seat knows ---

/** Cards played (remembered with `memory`), cards unseen, voids and missing pairs per seat */
export function knowledge(v, memory = 1, rng = null) {
  const ctx = ctxOf(v);
  const played = [];
  const voids = [0, 1, 2, 3].map(() => new Set());
  const noPairs = [0, 1, 2, 3].map(() => new Set());
  const all = [...v.tricks.map((t) => t.plays), v.trick.length ? v.trick : null].filter(Boolean);
  for (const plays of all) {
    const lead = classify(plays[0].cards, ctx);
    for (const p of plays) {
      for (const c of p.cards) played.push(c);
      if (p === plays[0] || p.seat === v.seat) continue;
      const inSuit = p.cards.filter((c) => classOf(c, ctx) === lead.cls);
      if (inSuit.length < lead.n) voids[p.seat].add(lead.cls);
      else if (lead.pairs > 0 && pairsOf(inSuit).length < lead.pairs) noPairs[p.seat].add(lead.cls);
    }
  }
  // Easy forgets: a forgotten card counts as still out
  const remembered = memory >= 1 || !rng ? played : played.filter(() => U(rng) < memory);
  const known = [...v.hand, ...remembered, ...(v.buried ?? [])];
  const unseen = without(ALL, known);
  // Cards shown in declarations and not played since are known to be in that seat's hand
  const held = [[], [], [], []];
  const playedSet = played.slice();
  for (const d of v.declarations ?? []) {
    if (d.seat === v.seat) continue;
    for (const c of d.cards) {
      const i = playedSet.indexOf(c);
      if (i >= 0) { playedSet.splice(i, 1); continue; }
      if (!held[d.seat].includes(c)) held[d.seat].push(c);
    }
  }
  if (memory < 1 && rng) for (let s = 0; s < 4; s++) for (const cls of [...voids[s]]) if (U(rng) > memory) voids[s].delete(cls);
  return { played, unseen, voids, noPairs, held, ctx };
}

/** Chance that a hand of n cards, drawn from u unseen, holds at least one of h particular cards */
const pAny = (h, u, n) => (h <= 0 || n <= 0 ? 0 : u <= 0 ? 0 : 1 - Math.pow(Math.max(0, 1 - h / u), n));
/** Chance it holds both copies of a face */
const pBoth = (u, n) => (u <= 1 ? 0 : Math.min(1, (n / u) * ((n - 1) / (u - 1))));

/** How many cards others hold, and the unseen pool size (others' hands plus the kitty if this seat didn't bury it) */
function pool(v, know) {
  return { u: know.unseen.length, counts: v.counts };
}

/** Chance that `seat` can beat a play of power `pw` against lead `lead`, from what's unseen */
function pBeat(seat, lead, pw, v, know) {
  const ctx = know.ctx;
  const n = v.counts[seat] - (v.trick.some((p) => p.seat === seat) ? 0 : 0);
  if (n <= 0) return 0;
  const u = know.unseen.length;
  const held = know.held[seat];
  const voidLed = know.voids[seat].has(lead.cls);
  const cls = lead.cls;
  const inClass = know.unseen.filter((c) => classOf(c, ctx) === cls);
  const trumps = know.unseen.filter((c) => classOf(c, ctx) === TRUMP);
  // The chance they're void in the led suit (known, or likely when few are out)
  let pVoid = voidLed ? 1 : cls === TRUMP ? Math.pow(Math.max(0, 1 - inClass.length / Math.max(1, u)), n) : Math.pow(Math.max(0, 1 - inClass.length / Math.max(1, u)), n);
  if (held.some((c) => classOf(c, ctx) === cls)) pVoid = 0;
  const shape = lead.kind;
  const higher = (cards, tier) => cards.filter((c) => tier > pw.tier || keyOf(c, ctx) > pw.key);
  if (shape === 'throw') {
    if (cls === TRUMP) return 0;
    // Trumping a throw needs as many trump pairs: rare unless the throw is small
    if (pw.tier === 0) return pVoid * (lead.pairs ? pairOdds(trumps, lead.pairs, u, n, ctx, -1) : pAny(trumps.length, u, n) * 0.9) * (lead.n <= 3 ? 1 : 0.6);
    return pVoid * pAny(higher(trumps, 1).length, u, n) * 0.5;
  }
  let pSuit = 0, pTrump = 0;
  if (pw.tier === 0) {
    // In the suit: a higher card of the same shape
    if (!voidLed) {
      if (shape === 'single') pSuit = held.some((c) => classOf(c, ctx) === cls && keyOf(c, ctx) > pw.key) ? 1 : pAny(higher(inClass, 0).length, u, n);
      else pSuit = pairOdds(inClass, shape === 'pair' ? 1 : lead.length, u, n, ctx, pw.key, shape === 'tractor');
      if (know.noPairs[seat].has(cls) && shape !== 'single') pSuit = 0;
    }
    if (cls !== TRUMP) {
      if (shape === 'single') pTrump = pAny(trumps.length, u, n);
      else pTrump = pairOdds(trumps, shape === 'pair' ? 1 : lead.length, u, n, ctx, -1, shape === 'tractor');
      if (held.some((c) => classOf(c, ctx) === TRUMP)) pTrump = Math.max(pTrump, shape === 'single' ? 1 : pTrump);
    }
    return Math.min(1, pSuit * (1 - pVoid) + pTrump * pVoid);
  }
  // Already trumped: only a higher trump of the shape, from someone void too
  if (shape === 'single') pTrump = pAny(higher(trumps, 1).length, u, n);
  else pTrump = pairOdds(trumps, shape === 'pair' ? 1 : lead.length, u, n, ctx, pw.key, shape === 'tractor');
  return pVoid * pTrump;
}

/** Chance of holding a pair (or a run of `len` pairs) above `key` among these unseen cards */
function pairOdds(cards, len, u, n, ctx, key, tractor = false) {
  const faces = new Map();
  for (const c of cards) { if (keyOf(c, ctx) <= key) continue; const f = faceOf(c); faces.set(f, (faces.get(f) ?? 0) + 1); }
  const both = [...faces.values()].filter((x) => x >= 2).length;
  const p1 = pBoth(u, n);
  if (!tractor && len <= 1) return 1 - Math.pow(1 - p1, both);
  // A run of len pairs: the chance is small; count adjacent candidates roughly
  return Math.min(1, (1 - Math.pow(1 - p1, both)) * Math.pow(p1 * 2, len - 1));
}

/** Seats still to play after `seat` in the current trick */
function after(v, seat) {
  const out = [];
  const played = v.trick.length + 1;
  for (let k = 1; k <= 4 - played; k++) out.push((seat + k) % 4);
  return out;
}

/** The chance our side wins the trick if `cards` is played now (as a lead or a follow) */
function winChance(v, cards, know) {
  const ctx = know.ctx;
  const trick = [...v.trick, { seat: v.seat, cards }];
  const w = winningPlay(trick, ctx);
  const ours = (s) => teamOf(s) === teamOf(v.seat);
  let pWe = ours(w.seat) ? 1 : 0;
  for (const s of after(v, v.seat)) {
    const pb = pBeat(s, w.lead, w.power, v, know);
    if (ours(s)) pWe = pWe + (1 - pWe) * pb * 0.85;
    else pWe *= 1 - pb;
  }
  return pWe;
}

/** What a card is worth kept for later: its chance of winning a trick, roughly */
function keepValue(c, ctx, persona) {
  const k = keyOf(c, ctx);
  if (isTrump(c, ctx)) {
    const top = k >= 14 ? 1 + persona.patient * 0.6 : 1;
    return (2.5 + k * 0.85) * top;
  }
  return k >= 11 ? 6.5 : k === 10 ? 3.5 : k === 9 ? 1.8 : k === 8 ? 0.9 : k * 0.08;
}

/** Points the trick would hold: those in it, those in `cards`, and a guess at what's still to come */
function stakes(v, cards, pWe) {
  const now = pointsIn(v.trick.flatMap((p) => p.cards)) + pointsIn(cards);
  const left = 3 - v.trick.length;
  // Partners feed a trick their side looks like winning; opponents throw small
  return now + left * (pWe > 0.6 ? 3.5 : pWe < 0.4 ? 1.5 : 2.5);
}

/** Pairs broken by playing these cards (the rest of the pair stays behind) */
function brokenPairs(hand, cards) {
  let n = 0;
  for (const p of pairsOf(hand)) {
    const a = cards.includes(p[0]), b = cards.includes(p[1]);
    if (a !== b) n++;
  }
  return n;
}

/** Is this part sure to win against the suit (no unseen card or pair above it)? */
function isTop(part, cls, know) {
  const ctx = know.ctx;
  const inClass = know.unseen.filter((c) => classOf(c, ctx) === cls);
  if (part.size === 'single') return !inClass.some((c) => keyOf(c, ctx) > part.key);
  const faces = new Map();
  for (const c of inClass) { if (keyOf(c, ctx) <= part.key) continue; faces.set(faceOf(c), (faces.get(faceOf(c)) ?? 0) + 1); }
  const pairsAbove = [...faces.entries()].filter(([, x]) => x >= 2).map(([f]) => f);
  if (part.size === 'pair') return pairsAbove.length === 0;
  // A tractor: no run of as many pairs above it
  const keys = new Set(pairsAbove.map((f) => keyOf(f, ctx)));
  for (const top of keys) {
    let ok = true;
    for (let k = top - part.length + 1; k <= top; k++) if (!keys.has(k)) { ok = false; break; }
    if (ok) return false;
  }
  return true;
}

/** Each class's sure parts (tops), from the top down, as candidate throws */
function topThrows(v, know) {
  const ctx = know.ctx;
  const out = [];
  for (const [cls, cards] of byClass(v.hand, ctx)) {
    const st = structure(cards, ctx);
    const parts = partsOf(st).filter((p) => isTop(p, cls, know));
    // Lower parts become tops once the higher ones are in the throw: count cards out above, less the ones thrown
    if (parts.length >= 2) out.push({ cls, cards: parts.flatMap((p) => p.cards), parts: parts.length });
    // Also: every sure single in a plain suit after the top ones
    const singles = cards.filter((c) => isTop({ size: 'single', key: keyOf(c, ctx) }, cls, know));
    if (singles.length >= 2 && singles.length !== parts.flatMap((p) => p.cards).length) out.push({ cls, cards: singles, parts: singles.length });
  }
  return out;
}

// --- declaring ---

/** A robot's declaration now, or null to wait. Reasons for hints. */
export function chooseDeclare(v, persona = {}, rng = null) {
  const opts = declareOptions({ phase: 'deal', declarations: v.declarations, hands: { [v.seat]: v.hand }, level: v.level }, v.seat);
  if (!opts.length) return null;
  const bidder = persona.bidder ?? 0.5;
  const hand = v.hand;
  const k = hand.length; // dealt so far
  const level = v.level;
  const cur = v.declarations[v.declarations.length - 1] ?? null;
  const jokers = hand.filter((c) => faceOf(c) >= 52).length;
  const levels = hand.filter((c) => rankOf(c) === level).length;
  const strength = (suit) => {
    const own = hand.filter((c) => suitOf(c) === suit && rankOf(c) !== level);
    const high = own.filter((c) => rankOf(c) >= 10).length;
    const pairs = pairsOf(own).length;
    return own.length + high * 0.4 + pairs * 0.8 + jokers * 0.7 + levels * 0.6;
  };
  // Expected per suit so far: k/4 cards (about), and a decent trump hand runs longer than that
  const need = (k / 4) * (1.25 - bidder * 0.35) + 2.2 - bidder * 1.2 - (v.firstHand ? 0.6 : 0) - (k >= 22 ? 0.8 : 0);
  let best = null, bestScore = -Infinity;
  for (const cards of opts) {
    const d = declarationOf(cards, level);
    let score;
    if (d.kind === 'jokers') {
      // No trumps suits a hand of aces and pairs with no long suit
      const suits = [0, 1, 2, 3].map((s) => hand.filter((c) => suitOf(c) === s).length);
      const aces = hand.filter((c) => rankOf(c) === 12 && level !== 12).length;
      score = aces * 1.2 + pairsOf(hand).length * 0.5 - Math.max(...suits) * 0.6 + (cur && teamOf(cur.seat) !== teamOf(v.seat) ? 1.5 : -3) - 2.5 + bidder;
      if (k < 18) score -= 3;
    } else {
      score = strength(d.suit) - need + (d.kind === 'pair' ? 0.8 : 0);
      if (cur) {
        if (cur.seat === v.seat && cur.suit === d.suit) score -= 0.6; // strengthening its own call: only if worried
        else if (teamOf(cur.seat) === teamOf(v.seat)) score -= strength(cur.suit) >= strength(d.suit) - 1 ? 9 : 1.5;
        else score += 1;
      }
    }
    if (score > bestScore) { bestScore = score; best = { cards, d }; }
  }
  if (!best || bestScore < 0) return null;
  if (rng && U(rng) < 0.25 * (1 - bidder) && k < 20 && !cur) return null; // some wait a little longer
  const d = best.d;
  const what = d.kind === 'jokers' ? 'a pair of jokers: no trumps' : `${d.kind === 'pair' ? 'a pair' : 'a single'} to make ${className(d.suit)} trumps`;
  return { type: 'declare', seat: v.seat, cards: best.cards, reason: `Declare with ${what}: it's your strongest suit so far.` };
}

// --- burying ---

/** The 8 cards to bury: { cards, reason } */
export function chooseBury(v, persona = {}) {
  const ctx = ctxOf(v);
  const hand = v.hand;
  const trumps = hand.filter((c) => isTrump(c, ctx));
  const topTrumps = trumps.filter((c) => keyOf(c, ctx) >= 12).length;
  // Safe to bury points when the trumps should win the last trick
  const safe = trumps.length >= 12 + (persona.careful ?? 0.6) * 2 && topTrumps >= 3;
  const plainBy = byClass(hand.filter((c) => !isTrump(c, ctx)), ctx);
  const cost = (c) => {
    if (isTrump(c, ctx)) return 100 + keyOf(c, ctx);
    const k = keyOf(c, ctx);
    let x = k * 1.1 + (k >= 11 ? 18 : k >= 10 ? 7 : 0);
    if (pairsOf(hand).some((p) => p.includes(c))) x += 14;
    if (pointsOf(c)) x += safe ? 3 : 22 + pointsOf(c);
    const len = plainBy.get(classOf(c, ctx))?.length ?? 0;
    x += len * 1.6; // shorter suits go first, towards a void
    return x;
  };
  // Void the shortest plain suits that can be buried whole, cheaply
  const chosen = [];
  const suits = [...plainBy.entries()].sort((a, b) => a[1].length - b[1].length);
  for (const [, cards] of suits) {
    if (chosen.length + cards.length > KITTY) continue;
    const bad = cards.some((c) => keyOf(c, ctx) >= 11 || (pointsOf(c) && !safe) || pairsOf(cards).length);
    if (bad || cards.length > 3) continue;
    chosen.push(...cards);
  }
  const rest = hand.filter((c) => !chosen.includes(c)).sort((a, b) => cost(a) - cost(b));
  const cards = [...chosen, ...rest].slice(0, KITTY);
  const voided = suits.filter(([, cs]) => cs.every((c) => cards.includes(c))).map(([cls]) => className(cls));
  const pts = pointsIn(cards);
  const reason = `Bury ${voided.length ? `all your ${voided.join(' and ')} (so you can trump them) and ` : ''}low cards${pts ? `, with ${pts} points: your trumps should win the last trick` : ', keeping points out of the kitty'}.`;
  return { cards, reason };
}

// --- playing ---

/** Candidate plays now: leads (singles, pairs, tractors, sure throws) or a spread of follows */
function candidates(v, know) {
  const ctx = know.ctx;
  if (v.trick.length) return followChoices(v.hand, classify(v.trick[0].cards, ctx), ctx, v.trick);
  const out = simpleLeads(v.hand, ctx);
  for (const t of topThrows(v, know)) if (!out.some((o) => o.length === t.cards.length && o.every((c) => t.cards.includes(c)))) out.push(t.cards);
  return out;
}

/** Scores each candidate: [{ cards, score, why }] */
export function scorePlays(v, cands, know, persona = {}, rng = null) {
  const ctx = know.ctx;
  const me = v.seat;
  const defender = teamOf(me) !== teamOf(v.starter);
  const bold = persona.bold ?? 0.5, careful = persona.careful ?? 0.6, tricky = persona.tricky ?? 0;
  const left = v.hand.length;
  const kittyPts = v.buried ? pointsIn(v.buried) : 12;
  const myTrumps = v.hand.filter((c) => isTrump(c, ctx)).length;
  const unseenTrumps = know.unseen.filter((c) => isTrump(c, ctx)).length;
  return cands.map((cards) => {
    const p = winChance(v, cards, know);
    // The last trick carries the kitty, multiplied by twice the cards led
    const last = left === cards.length;
    const leadN = v.trick.length ? v.trick[0].cards.length : cards.length;
    const pts = stakes(v, cards, p) + (last ? kittyPts * 2 * leadN : 0);
    let score = (2 * p - 1) * pts;
    let why = '';
    // What the cards would be worth later
    const spent = cards.reduce((a, c) => a + keepValue(c, ctx, persona), 0);
    score -= spent * (0.55 - bold * 0.2) * (p > 0.5 ? 0.6 : 1);
    score -= brokenPairs(v.hand, cards) * 2.5;
    const lead = !v.trick.length;
    const c0 = classify(cards, ctx);
    if (lead) {
      const plain = c0.cls !== TRUMP;
      const suitLen = v.hand.filter((c) => classOf(c, ctx) === c0.cls).length;
      const tops = c0.kind === 'throw' ? partsOf(c0.st).every((pt) => isTop(pt, c0.cls, know)) : isTop({ size: c0.kind === 'tractor' ? 'tractor' : c0.kind, key: c0.key, length: c0.length }, c0.cls, know);
      if (tops) {
        score += 3 + cards.length * 1.4 + pointsIn(cards) * 0.4;
        if (plain) {
          // Before someone runs out of the suit and trumps it
          const outIn = know.unseen.filter((c) => classOf(c, ctx) === c0.cls).length;
          score += outIn >= 6 ? 2 : -1.5;
        }
        why = c0.kind === 'throw' ? `Throw your top ${className(c0.cls)}: nobody can beat any of them.` : `Lead the top ${describe(cards, ctx).toLowerCase()}: nothing out beats it.`;
      } else if (c0.kind === 'throw') {
        score -= 10 * cards.length; // a throw that might be withdrawn costs 10 a card
      }
      if (c0.kind === 'pair' || c0.kind === 'tractor') { score += 1.5 + c0.pairs; why ||= `Lead ${describe(cards, ctx).toLowerCase()}: the others must break pairs to follow.`; }
      if (plain && c0.kind === 'single' && !tops) {
        score += Math.max(0, 3 - suitLen) * 1.2; // shorten a short suit towards a void
        if (pointsOf(cards[0])) score -= 4;
        // A suit partner is void in (and it has trumps), while the opponents aren't
        const partner = partnerOf(me);
        if (know.voids[partner].has(c0.cls) && ![1, 3].map((d) => (me + d) % 4).some((s) => know.voids[s].has(c0.cls))) { score += 5; why = `Lead ${className(c0.cls)}: your partner is out of them and can trump.`; }
        why ||= `Lead a low ${className(c0.cls).replace(/s$/, '')} from a short suit.`;
      }
      if (plain && [1, 3].map((d) => (me + d) % 4).some((s) => know.voids[s].has(c0.cls)) && unseenTrumps > 0) score -= 4;
      if (!plain && !defender && myTrumps * 3 > unseenTrumps * 1.4 && c0.kind !== 'throw') { score += 2 + (myTrumps - unseenTrumps / 3) * 0.4; why ||= 'Lead trumps: you hold the most, so draw theirs out.'; }
      if (tricky > 0 && rng && U(rng) < tricky * 0.15) score += 2;
    } else {
      const w = winningPlay(v.trick, ctx);
      const partnerWinning = teamOf(w.seat) === teamOf(me);
      if (partnerWinning && p > 0.75 && pointsIn(cards)) why = `Your partner is winning this trick: give it your points (${pointsIn(cards)}).`;
      else if (beats(cards, v.trick, ctx) && p > 0.5) why = pointsIn(v.trick.flatMap((x) => x.cards)) ? 'Take the trick: it has points in it.' : 'Win the trick cheaply.';
      else why = partnerWinning ? 'Your partner has this trick: play low.' : 'You can’t win it: play your least useful cards.';
      if (careful > 0.6 && partnerWinning && p < 0.7) score -= pointsIn(cards) * 0.4;
    }
    return { cards, score, why, p };
  });
}

/** The play to make now */
function choosePlay(v, level, persona, rng) {
  const know = knowledge(v, level.memory ?? 1, rng);
  const cands = candidates(v, know);
  if (cands.length === 1) return { cards: cands[0], why: v.trick.length ? 'The only way to follow.' : 'The only card left.' };
  const scored = scorePlays(v, cands, know, persona, rng).sort((a, b) => b.score - a.score);
  // Hard looks ahead late in the hand
  if ((level.search ?? 0) > 0 && v.hand.length <= 6) {
    const best = search(v, scored.slice(0, 4), know, level.search, rng, persona);
    if (best) return best;
  }
  if ((level.mistakes ?? 0) > 0 && scored.length > 1 && U(rng) < level.mistakes) {
    // A slip: one of the next few, or a random legal play
    const pick = U(rng) < 0.5 ? scored[1 + randomInt(rng, Math.min(3, scored.length - 1))] : scored[randomInt(rng, scored.length)];
    return { cards: pick.cards, why: pick.why };
  }
  return { cards: scored[0].cards, why: scored[0].why };
}

// --- Hard: playouts over random deals of the unseen cards ---

/** Deals the unseen cards to the other seats (and the kitty, if this seat didn't bury it), keeping known voids and shown cards */
function sampleDeal(v, know, rng) {
  const ctx = know.ctx;
  const others = [1, 2, 3].map((d) => (v.seat + d) % 4);
  const hands = [[], [], [], []];
  hands[v.seat] = v.hand.slice();
  let pool = know.unseen.slice();
  for (const s of others) for (const c of know.held[s]) { const i = pool.indexOf(c); if (i >= 0 && hands[s].length < v.counts[s]) { hands[s].push(c); pool.splice(i, 1); } }
  for (let i = pool.length - 1; i > 0; i--) { const j = randomInt(rng, i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // Most constrained first
  const order = others.slice().sort((a, b) => know.voids[b].size - know.voids[a].size);
  for (const s of order) {
    const need = v.counts[s] - hands[s].length;
    for (let k = 0; k < need; k++) {
      let i = pool.findIndex((c) => !know.voids[s].has(classOf(c, ctx)));
      if (i < 0) i = 0;
      if (i >= pool.length) break;
      hands[s].push(pool.splice(i, 1)[0]);
    }
  }
  const buried = v.buried ?? pool.slice(0, KITTY);
  return { hands, buried };
}

/** A fast policy for playouts: lead pairs and top-looking cards, follow cheaply, feed a partner who's winning, trump in for points */
function quickPlay(sim, seat) {
  const ctx = sim.ctx;
  const hand = sim.hands[seat];
  if (!sim.trick.length) {
    const st = byClass(hand, ctx);
    let best = null, bestS = -Infinity;
    for (const [cls, cards] of st) {
      const pr = pairsOf(cards);
      const tr = tractorsIn(cards, ctx);
      const opts = [...tr.map((t) => t.cards), ...pr, [cards[cards.length - 1]], [cards[0]]];
      for (const o of opts) {
        const k = keyOf(o[o.length - 1], ctx);
        const s = o.length * 2 + (k >= 10 ? k * 0.6 : -k * 0.1) - (cls === TRUMP ? 3 : 0) - pointsIn(o) * (k >= 11 ? 0 : 0.3);
        if (s > bestS) { bestS = s; best = o; }
      }
    }
    return best;
  }
  const lead = classify(sim.trick[0].cards, ctx);
  const choices = followChoices(hand, lead, ctx, sim.trick);
  const w = winningPlay(sim.trick, ctx);
  const partner = (w.seat & 1) === (seat & 1);
  const pts = pointsIn(sim.trick.flatMap((p) => p.cards));
  let best = choices[0], bestS = -Infinity;
  for (const o of choices) {
    const win = beats(o, sim.trick, ctx);
    const spend = o.reduce((a, c) => a + (isTrump(c, ctx) ? 2 + keyOf(c, ctx) * 0.4 : keyOf(c, ctx) >= 10 ? 3 : 0), 0);
    let s = -spend;
    if (partner) s += pointsIn(o) * 0.8 - (win ? 4 : 0);
    else if (win) s += (pts + pointsIn(o)) * 1.2 + 3 - (sim.trick.length < 3 ? 2 : 0);
    else s -= pointsIn(o) * 1.2;
    if (s > bestS) { bestS = s; best = o; }
  }
  return best;
}

/** Plays a move in a playout (mutating), with the throw's check; returns nothing */
function simStep(sim, seat, cards0) {
  const ctx = sim.ctx;
  let cards = cards0;
  if (!sim.trick.length) {
    const c = classify(cards, ctx);
    if (c.kind === 'throw') {
      const others = [1, 2, 3].map((d) => (seat + d) % 4).map((s) => ({ seat: s, hand: sim.hands[s] }));
      const fail = throwCheck(cards, ctx, others);
      if (fail) {
        const pen = 10 * (cards.length - fail.part.cards.length);
        sim.points += (seat & 1) !== (sim.starter & 1) ? -pen : pen;
        cards = fail.part.cards;
      }
    }
  }
  sim.hands[seat] = without(sim.hands[seat], cards);
  sim.trick.push({ seat, cards });
  if (sim.trick.length < 4) { sim.turn = (seat + 1) % 4; return; }
  const w = winningPlay(sim.trick, ctx);
  const pts = pointsIn(sim.trick.flatMap((p) => p.cards));
  const def = (w.seat & 1) !== (sim.starter & 1);
  if (def) sim.points += pts;
  const n = sim.trick[0].cards.length;
  sim.trick = [];
  sim.turn = w.seat;
  if (sim.hands.every((h) => !h.length) && def) sim.points += pointsIn(sim.buried) * 2 * n;
}

/** Each candidate played out over sampled deals; the best for this seat's side. Budget in plays simulated. */
function search(v, top, know, budget, rng, persona) {
  if (top.length < 2) return null;
  const ctx = know.ctx;
  const defender = teamOf(v.seat) !== teamOf(v.starter);
  // The budget counts plays simulated (about 7 a unit): Hard’s 400 is some 2,000 plays, a few tens of ms on a phone
  const playsLeft = v.counts.reduce((a, b) => a + b, 0) / 1.5;
  const per = Math.max(4, Math.floor((budget * 5) / Math.max(1, top.length * playsLeft)));
  const deals = [];
  for (let k = 0; k < per; k++) deals.push(sampleDeal(v, know, rng));
  let best = null, bestV = -Infinity;
  for (const cand of top) {
    let total = 0;
    for (const d of deals) {
      const sim = { ctx, hands: d.hands.map((h) => h.slice()), buried: d.buried, trick: v.trick.map((p) => ({ seat: p.seat, cards: p.cards.slice() })), starter: v.starter, points: v.points, turn: v.seat };
      simStep(sim, v.seat, cand.cards);
      let guard = 0;
      while (sim.hands.some((h) => h.length) && guard++ < 200) {
        const s = sim.turn;
        const play = quickPlay(sim, s);
        if (!play) break;
        simStep(sim, s, play);
      }
      total += defender ? sim.points : -sim.points;
    }
    const value = total / deals.length + cand.score * 0.15;
    if (value > bestV) { bestV = value; best = cand; }
  }
  return best ? { cards: best.cards, why: best.why || 'Played out over many deals of the unseen cards, this does best.' } : null;
}

// --- the entry point ---

/**
 * Shengji's own tuning of the shared difficulties (by id), set with npm run balance against the plan's targets. A slip here (a random
 * play, or the next best) costs far more than in a shedding game, and a match of some 30 hands magnifies a small edge a hand, so the
 * three sit closer than the shared rates: Easy slips far less often, and Hard (strong with its search) slips now and then and forgets
 * a little. A level without an id (the coach) is used as given.
 */
export const TUNE = {
  easy: { mistakes: 0.1, memory: 0.6 },
  normal: { mistakes: 0.05, memory: 0.9 },
  hard: { mistakes: 0.04, memory: 0.9 }
};

/** ctx: { level: { mistakes, memory, search }, persona, seed } → a move with a one-line `reason` (for hints), or null to wait */
export function decide(v, ctx = {}) {
  const given = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const level = given.id ? { ...given, ...(TUNE[given.id] ?? {}) } : given;
  const persona = ctx.persona ?? {};
  const rng = rngFrom(ctx.seed);
  if (v.phase === 'deal') return chooseDeclare(v, persona, rng);
  if (v.phase === 'bury') {
    if (v.turn !== v.seat) return null;
    const b = chooseBury(v, persona);
    return { type: 'bury', seat: v.seat, cards: b.cards, reason: b.reason };
  }
  if (v.phase !== 'play' || v.turn !== v.seat) return null;
  const choice = choosePlay(v, level, persona, rng);
  return { type: 'play', seat: v.seat, cards: choice.cards, reason: choice.why || 'A sound play.' };
}

export { knowledge as know, candidates };
