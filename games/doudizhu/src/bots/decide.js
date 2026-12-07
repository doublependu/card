// The Dou Dizhu robots. They decide from the view only (what that seat may see). Pure: runs in the worker, the page and Node.
//
// Bidding: a robot plans its 17 cards (plan.js) and bids by how fast the hand clears, plus its control cards (the rocket, bombs, 2s and
// jokers); bolder bidders (the `bidder` trait) bid on less.
// Play: every robot plans its hand as plays and weighs each legal move by the plan it leaves. The landlord keeps control and blocks a
// peasant who's nearly out. The two peasants work together: the one after the landlord plays to stop the landlord, the other doesn't
// beat its partner's plays and feeds it low cards when it's nearly out; neither leads singles into a landlord on one card. Bombs and the
// rocket are held for the moments that win: to stop a hand that's about to go out, or when the hand can run home after taking the lead.
// Easy forgets what was played and slips often; Normal counts the 2s, jokers and aces and slips now and then; Hard remembers everything
// and, near the end of a hand, plays each candidate out over random deals of the unseen cards (a budget of playouts counted in
// iterations, so the same seed plays the same way however busy the machine is).

import { rngFrom, determinize } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import {
  legalFromView, classify, classifyCounts, beats, describe, rankKey, countsOf, sortCards, ALL, ACE, TWO, BLACK, RED, RANKS_N
} from '../rules/doudizhu.js';
import { makePlanner, unseenCounts } from './plan.js';

const P = (rng) => rng() / 4294967296;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lower = (s) => s.replace(/^./, (x) => x.toLowerCase());
const what = (cards) => { const c = classify(cards); return c?.type === 'single' ? describe(c) : lower(describe(c)); };
const isBomb = (c) => c.type === 'bomb' || c.type === 'rocket';

/**
 * How often each level slips (times its `mistakes`), how far down its list Normal's slips reach, how often an Easy slip is a pass it
 * didn't need, how far below the best a near miss may score, and Hard's slips before the endgame. Tuned with npm run balance.
 */
export const SLIP = { easy: 1, normal: 3, choices: 3, margin: 1.2, pass: 0.7, hard: 0.15 };
/** What letting an enemy's play through costs (a pass's penalty): for a peasant facing the landlord, more for the stopper, the last
 * chance and a landlord short of cards; for the landlord facing a peasant. Tuned with npm run sim. */
export const DENY = { peasant: 0.3, careful: 0.3, stopper: 0.3, last: 0.3, low: 0.6, lord: 0.15 };
/** Team play: how much less a peasant holds back its control cards, how weak a partner's play must be to top it before the landlord
 * plays, what topping it is worth, and how much a peasant prefers a high card against the landlord's low singles and pairs */
export const TEAM = { keep: 0.6, weak: 0.3, top: 0.4, push: 0 };
/** Leading into an enemy on its last card (or two): what a beatable single (or pair) costs */
export const LAST = { single: 2, careful: 0.7, pair: 1 };
/** Hard searches when its hand is down to `hand` cards or an enemy's to `enemy` (Pip's hints search from earlier) */
export const HARD = { hand: 6, enemy: 2 };
export const COACH_SEARCH = { hand: 9, enemy: 4 };
/** Pip's level for hints (and the learner strategy): Hard's memory and search, no slips */
export const COACH_LEVEL = { id: 'coach', mistakes: 0, memory: 1, search: 300, coach: true };

/** The played cards a robot remembers: everything on the table this round, and the rest with chance `memory` */
export function remembered(v, memory, rng) {
  if (memory >= 1 || !rng) return v.played;
  const recent = new Set(v.log.slice(-6).flatMap((e) => e.cards ?? []));
  return v.played.filter((c) => recent.has(c) || P(rng) < memory);
}

/** Who's who from a seat's view: its side, its partner, the enemy hands and their sizes */
export function sides(v) {
  const L = v.landlord;
  const me = v.seat;
  const isL = me === L;
  const partner = isL || L < 0 ? -1 : 3 - L - me;
  const enemies = isL ? [0, 1, 2].filter((s) => s !== me) : [L];
  const enemyMin = Math.min(...enemies.map((s) => v.counts[s]));
  const enemyMax = Math.max(...enemies.map((s) => v.counts[s]));
  // The peasant who plays right after the landlord: the one who stops it
  const after = (L + 1) % 3;
  return { L, isL, partner, enemies, enemyMin, enemyMax, partnerCount: partner >= 0 ? v.counts[partner] : 99, stopper: !isL && me === after, after };
}

/** The unseen cards' rank counts, less what's known to be in the landlord's hand (its turned-up cards not yet played) */
function knowledge(v, memory, rng) {
  const seen = remembered(v, memory, rng);
  return unseenCounts(v.hand, seen);
}

function plannerFor(v, side, memory, rng) {
  const unseen = knowledge(v, memory, rng);
  const total = unseen.reduce((a, b) => a + b, 0) || 1;
  // One enemy hand's share of the unseen cards: the landlord's two enemies hold all of them between them; a peasant's one enemy
  // (the landlord) holds its count of them
  const share = side.isL ? 0.5 : clamp(v.counts[side.L] / total, 0.15, 0.85);
  return makePlanner(v.hand, { unseen, opps: side.enemies.length, share, maxOpp: side.enemyMax });
}

// --- bidding ---

/** How strong a hand is to play as landlord: about how many weak plays it would leave (lower is stronger), and its control cards */
export function handStrength(hand) {
  const cnt = countsOf(hand);
  const planner = makePlanner(hand, { opps: 2, share: 0.5, maxOpp: 17 });
  const cost = planner.plan().cost;
  let controls = cnt[TWO] * 1 + cnt[BLACK] * 1.2 + cnt[RED] * 1.6 + cnt[ACE] * 0.3;
  for (let r = 0; r <= TWO; r++) if (cnt[r] === 4) controls += 1.5;
  if (cnt[BLACK] && cnt[RED]) controls += 1;
  return { cost, controls, value: controls - cost };
}

/** The hand values (controls less the plan's cost) at which a robot bids 1, 2 and 3, and how much more it takes to bid over someone.
 * Tuned with npm run sim: the landlord should win 40-50% of hands among robots */
export const BID_AT = { 1: -8, 2: -0.5, 3: 1, raise: 3.5 };

/** The bid a robot makes: the highest its hand is worth, if that's above the bid so far; else a pass */
export function chooseBid(v, persona = {}, rng = null, mistakes = 0) {
  const { value } = handStrength(v.hand);
  const bidder = persona.bidder ?? 0.5;
  // Thresholds for 1, 2 and 3 (value is controls less the plan's cost: about -6 for a middling hand, 0 or more for a strong one)
  const shift = (bidder - 0.5) * 1.6 + (rng && mistakes ? (P(rng) - 0.5) * mistakes * 6 : 0);
  const x = value + shift;
  // Over someone else's bid it takes a clearly better hand (BID_AT.raise more): a robot doesn't fight for every hand
  const up = v.high > 0 ? BID_AT.raise : 0;
  const worth = x >= BID_AT[3] + up ? 3 : x >= BID_AT[2] + up ? 2 : x >= BID_AT[1] + up ? 1 : 0;
  const bid = worth > v.high ? worth : 0;
  const reason = bid === 3 ? 'Bid 3: a strong hand, with control cards to win the lead back.'
    : bid ? `Bid ${bid}: a fair hand; the landlord’s three cards may help it.`
      : worth && worth <= v.high ? `Pass: your hand is worth ${worth}, not more than ${v.high}.` : 'Pass: too many loose low cards to take on both peasants.';
  return { type: 'bid', seat: v.seat, bid, reason };
}

// --- the play ---

/** Heuristic scores for each move; higher is better. Returns [{ move, score, reason }] */
export function scoreMoves(v, moves, { persona = {}, memory = 1, rng = null, names = null } = {}) {
  const bold = persona.bold ?? 0.5, patient = persona.patient ?? 0.5, careful = persona.careful ?? 0.6, tricky = persona.tricky ?? 0;
  const side = sides(v);
  const name = (s) => names?.[s] ?? (s === side.L ? 'The landlord' : 'A peasant');
  const planner = plannerFor(v, side, memory, rng);
  const plan = planner.plan();
  const total = plan.cost;
  const weak = plan.plays.filter((p) => p.control < 0.6 && !isBomb(p.combo));
  const handN = v.hand.length;
  const top = v.top;
  const byPartner = top && top.seat === side.partner;
  const urgency = clamp((7 - side.enemyMin) / 6, 0, 1);
  // How hard it holds back its control cards: less as the hand shrinks, not at all when an enemy is nearly out or it can run home
  let keep = clamp(0.3 + 0.6 * patient - 0.3 * bold, 0.1, 1) * clamp((handN - 3) / 9, 0, 1);
  if (side.enemyMin <= 1) keep = 0; else if (side.enemyMin <= 3) keep *= 0.35;
  if (weak.length <= 1) keep = 0;
  // A peasant holds back less: the landlord must be stopped, and the partner can take over
  if (!side.isL) keep *= TEAM.keep;
  const lowest = v.hand.length ? rankKey(sortCards(v.hand)[0]) : 0;
  return moves.map((m) => {
    if (m.type === 'pass') {
      let s = 0.05 + 0.1 * patient;
      let reason = 'Pass: nothing beats it without breaking up your hand.';
      if (byPartner) {
        s += 1.2;
        reason = `Pass: ${names ? name(side.partner) : 'your partner'} is winning this round.`;
      } else if (top) {
        const enemyCount = v.counts[top.seat];
        if (enemyCount <= 2) { s -= 1.2 * careful + 0.6; reason = `Pass, though ${name(top.seat).toLowerCase() === 'the landlord' ? 'the landlord' : name(top.seat)} is nearly out.`; }
        // Letting an enemy's play through hands it the lead, to shed another weak play: a peasant should stop the landlord (the
        // stopper first; the other is the last chance once the stopper has passed), all the more as the landlord's hand shrinks
        if (!side.isL && top.seat === side.L) {
          s -= DENY.peasant + DENY.careful * careful + DENY.low * clamp((9 - enemyCount) / 8, 0, 1);
          if (side.stopper) s -= DENY.stopper;
          else if (v.passes >= 1) s -= DENY.last;
        } else if (side.isL) s -= DENY.lord + DENY.low * 0.5 * clamp((9 - enemyCount) / 8, 0, 1);
        const keepers = plan.plays.filter((p) => p.combo.type === top.combo.type && beats(p.combo, top.combo) && p.control > 0.6 && !isBomb(p.combo));
        if (keepers.length && s > -0.5) reason = `Pass: keep ${what(keepers[keepers.length - 1].cards)} for when you need the lead back.`;
      }
      return { move: m, score: s, reason };
    }
    const combo = classify(m.cards);
    const { control: ctl } = planner.info(combo);
    const rest = handN - m.cards.length;
    if (rest === 0) return { move: m, score: 100, reason: `Go out with ${what(m.cards)}!` };
    const after = planner.costWithout(m.cards);
    const gain = total - after;
    let s = gain + m.cards.length * (0.05 + 0.2 * urgency);
    let reason = '';
    // After this play, can the hand run home? (every play left but one wins the lead back)
    const restPlan = gain > -5 ? planner.plan(without(v.hand, m.cards)) : null;
    const restWeak = restPlan ? restPlan.plays.filter((p) => p.control < 0.75 && !isBomb(p.combo)).length : 9;
    if (isBomb(combo)) {
      const enemyTop = top && !byPartner;
      if (byPartner) { s -= 5; reason = 'Don’t bomb your partner.'; }
      else if (restWeak <= 1 && ctl > 0.8) { s += 2.4; reason = `${combo.type === 'rocket' ? 'The rocket' : 'Bomb'} takes the lead, and the rest of your hand runs home.`; }
      else if (enemyTop && v.counts[top.seat] <= 3) { s += 1.2 + 1.5 * careful; reason = `${combo.type === 'rocket' ? 'Rocket' : 'Bomb'}: ${name(top.seat)} is nearly out.`; }
      else if (side.enemyMin <= 2) { s += 0.6 + careful; reason = `${combo.type === 'rocket' ? 'Rocket' : 'Bomb'}: an enemy is nearly out, so take control now.`; }
      else { s -= 1.4 + 1.2 * patient - 0.9 * bold; reason = `${describe(combo)}: it doubles the stake.`; }
    } else if (!top) {
      // Leading
      s += { single: 0, pair: 0.1, triple: 0.15, triple1: 0.3, triple2: 0.35, straight: 0.45, pairs: 0.45, plane: 0.5, plane1: 0.6, plane2: 0.6, four2: -0.6, four4: -0.6 }[combo.type] ?? 0;
      if (combo.type === 'four2' || combo.type === 'four4') s -= 0.8 * (1 - bold);
      s -= ctl * keep * 1.1;
      reason = m.cards.length >= 5 ? `Lead ${what(m.cards)}: lots of cards gone at once, and hard to follow.` : `Lead ${what(m.cards)}: it’s the weakest part of your hand.`;
      if (weak.length <= 1 && ctl > 0.9) { s += 1.5; reason = `Play your winners first: ${what(m.cards)} keeps the lead, then your last play goes out.`; }
      if (!side.isL && side.partnerCount <= 2) {
        // Feed the partner: a low single (or pair) it can beat with what it has left
        if (combo.type === 'single' && side.partnerCount === 1) { s += 1.6 - combo.rank / 10; reason = `${names ? name(side.partner) : 'Your partner'} has one card: lead a low single for it to beat.`; }
        else if (combo.type === 'pair' && side.partnerCount === 2) { s += 1.1 - combo.rank / 14; reason = `${names ? name(side.partner) : 'Your partner'} has two cards: lead a low pair for it.`; }
      }
      if (side.enemyMin === 1) {
        // A single the enemy's last card may beat loses the hand: lead sets first, then the singles that can't be beaten
        if (combo.type === 'single' && ctl < 0.99) { s -= LAST.single * (1 - ctl) + LAST.careful * careful; reason = `${side.isL ? 'A peasant has' : 'The landlord has'} one card left: lead more than one card, or a single nothing beats.`; }
        else if (combo.type !== 'single') { s += 0.45 * careful; reason = `${side.isL ? 'A peasant has' : 'The landlord has'} one card left: lead ${what(m.cards)}, which a single can’t beat.`; }
      } else if (side.enemyMin === 2 && combo.type === 'pair' && ctl < 0.95) s -= LAST.pair * (1 - ctl) + 0.3 * careful;
      if (combo.rank === lowest && combo.type !== 'single') s += 0.1;
      if (tricky && rng && P(rng) < tricky * 0.25) s += P(rng) * 0.6;
    } else {
      // Following
      s += ctl * 0.5;
      s -= ctl * keep * 1.3;
      reason = `Beat it with ${what(m.cards)}.`;
      if (ctl > 0.95) reason = `Take the lead with ${what(m.cards)}: nothing left out there beats it.`;
      if (byPartner) {
        // Only to go out soon, or when it's a sure winner that leaves a hand that runs home; or, playing just before the landlord, to
        // top a partner's low play the landlord would beat cheaply
        const partnerCtl = planner.info(top.combo).control;
        if (restWeak <= 1 && ctl > 0.9) { s += 0.3; reason = `Take over from your partner: ${what(m.cards)} wins, and your hand runs home.`; }
        else if (side.stopper || partnerCtl > TEAM.weak || ctl < 0.5 || side.partnerCount <= 2) { s -= 2.6; reason = 'Don’t beat your partner.'; }
        else { s += TEAM.top - 1.2; reason = `Top your partner’s low ${what(top.cards)} with ${what(m.cards)}, so the landlord can’t beat it cheaply.`; }
      } else {
        const enemyCount = v.counts[top.seat];
        if (!side.isL && top.seat === side.L && (side.stopper || v.passes >= 1)) {
          reason = `Stop the landlord: beat it with ${what(m.cards)}.`;
          // Play high against the landlord's low singles and pairs, so it can't run its small cards cheaply
          if (combo.type === 'single' || combo.type === 'pair') s += ctl * TEAM.push * (side.stopper ? 1 : 0.6);
        }
        if (enemyCount <= 2) {
          s += 0.7 * careful + ctl * 0.9 * careful;
          if (combo.type === 'single') s += (combo.rank / 14) * 1.4 * careful;
          reason = `Block: ${name(top.seat)} has ${enemyCount === 1 ? 'one card' : 'two cards'} left, so beat it high with ${what(m.cards)}.`;
        }
      }
      if (gain < -0.4 && !byPartner && side.enemyMin > 3) reason = `Beat it with ${what(m.cards)}, though it breaks up your hand.`;
    }
    s -= combo.rank / 3000;
    return { move: m, score: s, reason };
  });
}

function without(hand, cards) {
  const left = hand.slice();
  for (const c of cards) { const i = left.indexOf(c); if (i >= 0) left.splice(i, 1); }
  return left;
}

// --- Hard: playouts over random deals of the unseen cards, on rank counts ---

/** The cheapest play of `top`'s shape from counts `h` that beats it (no bombs), or null: { need: counts, combo } */
function follow(h, top) {
  const t = top.type, L = top.len;
  const need = new Array(RANKS_N).fill(0);
  const done = (type) => { const size = need.reduce((a, b) => a + b, 0); return { need, combo: classifyCounts(need, size) ?? { type, size, len: L, rank: -1, kick: [] } }; };
  const kick = (avoid, w, k) => {
    // The lowest k ranks outside `avoid` with exactly w cards first, then any with at least w
    const picks = [];
    for (const exact of [true, false]) {
      for (let r = 0; r < RANKS_N && picks.length < k; r++) {
        if (avoid(r) || picks.includes(r) || (w === 2 && r > TWO)) continue;
        if (exact ? h[r] === w : h[r] >= w) picks.push(r);
      }
    }
    if (picks.length < k) return false;
    if (w === 1 && picks.includes(BLACK) && picks.includes(RED)) return false;
    for (const r of picks) need[r] += w;
    return true;
  };
  if (t === 'single') {
    for (const exact of [true, false]) for (let r = top.rank + 1; r < RANKS_N; r++) if (exact ? h[r] === 1 : h[r] >= 1 && h[r] < 4) { need[r] = 1; return done(t); }
    return null;
  }
  if (t === 'pair' || t === 'triple' || t === 'triple1' || t === 'triple2') {
    const w = t === 'pair' ? 2 : 3;
    for (let r = top.rank + 1; r <= TWO; r++) {
      if (h[r] < w || h[r] === 4) continue;
      need.fill(0);
      need[r] = w;
      if (t === 'triple1' && !kick((x) => x === r, 1, 1)) continue;
      if (t === 'triple2' && !kick((x) => x === r, 2, 1)) continue;
      return done(t);
    }
    return null;
  }
  if (t === 'straight' || t === 'pairs' || t === 'plane' || t === 'plane1' || t === 'plane2') {
    const w = t === 'straight' ? 1 : t === 'pairs' ? 2 : 3;
    for (let hi = top.rank + 1; hi <= ACE; hi++) {
      let ok = true;
      for (let r = hi - L + 1; r <= hi && ok; r++) ok = h[r] >= w;
      if (!ok) continue;
      need.fill(0);
      for (let r = hi - L + 1; r <= hi; r++) need[r] = w;
      const inRun = (x) => x >= hi - L + 1 && x <= hi;
      if (t === 'plane1' && !kick(inRun, 1, L)) continue;
      if (t === 'plane2' && !kick(inRun, 2, L)) continue;
      return done(t);
    }
    return null;
  }
  return null;
}

/** A bomb (or the rocket) from counts that beats `top` (null: any), the lowest */
function bombFrom(h, top) {
  const need = new Array(RANKS_N).fill(0);
  for (let r = 0; r <= TWO; r++) {
    if (h[r] === 4 && (!top || top.type !== 'bomb' || r > top.rank) && top?.type !== 'rocket') { need[r] = 4; return { need, combo: { type: 'bomb', size: 4, len: 1, rank: r, kick: [] } }; }
  }
  if (h[BLACK] && h[RED] && top?.type !== 'rocket') { need[BLACK] = 1; need[RED] = 1; return { need, combo: { type: 'rocket', size: 2, len: 1, rank: RED, kick: [] } }; }
  return null;
}

/** A lead from counts: the whole hand if it's one play, else the lowest rank's set (a straight from it if there is one) */
function lead(h, size, enemyMin) {
  const all = classifyCounts(h, size);
  if (all) return { need: h.slice(), combo: all };
  const need = new Array(RANKS_N).fill(0);
  let low = 0;
  while (!h[low]) low++;
  // A straight starting at the lowest rank
  let hi = low;
  while (hi + 1 <= ACE && h[hi + 1] >= 1 && h[hi + 1] < 3) hi++;
  if (low <= ACE && hi - low >= 4 && h[low] === 1) {
    for (let r = low; r <= hi; r++) need[r] = 1;
    return { need, combo: classifyCounts(need, hi - low + 1) };
  }
  const k = h[low];
  if (k === 3) {
    need[low] = 3;
    let kick = -1;
    for (let r = 0; r < RANKS_N; r++) if (r !== low && h[r] === 1 && r <= TWO) { kick = r; break; }
    if (kick < 0) for (let r = 0; r <= TWO; r++) if (r !== low && h[r] === 2) { need[r] = 2; return { need, combo: classifyCounts(need, 5) }; }
    if (kick >= 0) { need[kick] = 1; return { need, combo: classifyCounts(need, 4) }; }
    return { need, combo: classifyCounts(need, 3) };
  }
  if (k === 4) { need[low] = 2; return { need, combo: classifyCounts(need, 2) }; }
  if (k === 1 && enemyMin === 1) {
    // Into a hand on one card: a pair if there is one, else the highest single
    for (let r = 0; r <= TWO; r++) if (h[r] === 2) { need[r] = 2; return { need, combo: classifyCounts(need, 2) }; }
    let top = RANKS_N - 1;
    while (!h[top]) top--;
    need[top] = 1;
    return { need, combo: classifyCounts(need, 1) };
  }
  need[low] = Math.min(k, 2);
  return { need, combo: classifyCounts(need, need[low]) };
}

/** Plays a hand out from `sim` (rank counts per seat), everyone playing quickly; returns the winner's seat */
function playout(sim, L, maxTurns = 120) {
  for (let t = 0; t < maxTurns; t++) {
    const seat = sim.turn;
    const h = sim.hands[seat];
    const size = sim.sizes[seat];
    const partner = seat === L ? -1 : 3 - L - seat;
    const enemyMin = seat === L ? Math.min(sim.sizes[(L + 1) % 3], sim.sizes[(L + 2) % 3]) : sim.sizes[L];
    let play = null;
    if (!sim.top) play = lead(h, size, enemyMin);
    else if (sim.top.seat !== partner) {
      const all = classifyCounts(h, size);
      if (all && beats(all, sim.top.combo)) play = { need: h.slice(), combo: all };
      else {
        play = follow(h, sim.top.combo);
        if (!play && (sim.sizes[sim.top.seat] <= 3 || size <= 3)) play = bombFrom(h, sim.top.combo);
      }
    } else {
      const all = classifyCounts(h, size);
      if (all && beats(all, sim.top.combo)) play = { need: h.slice(), combo: all };
    }
    if (play) {
      for (let r = 0; r < RANKS_N; r++) h[r] -= play.need[r];
      sim.sizes[seat] -= play.combo.size;
      if (!sim.sizes[seat]) return seat;
      sim.top = { seat, combo: play.combo };
      sim.passes = 0;
    } else if (sim.top) {
      sim.passes++;
      if (sim.passes >= 2) { sim.turn = sim.top.seat; sim.top = null; sim.passes = 0; continue; }
    }
    sim.turn = (seat + 1) % 3;
  }
  return -1;
}

/** Is it late enough in the hand for Hard to search? */
export const endgame = (v, w = HARD) => v.hand.length <= w.hand || sides(v).enemyMin <= w.enemy;

/** Hard's look-ahead: the best few moves, each played out over random deals of what it can't see */
function search(v, scored, budget, rng) {
  const top = scored.slice().sort((a, b) => b.score - a.score).slice(0, 4);
  if (top.length < 2 || top[0].score >= 100) return top[0];
  const side = sides(v);
  const known = new Set([...v.hand, ...v.played]);
  const unseen = ALL.filter((c) => !known.has(c));
  const counts = {};
  for (let s = 0; s < 3; s++) if (s !== v.seat) counts[s] = v.counts[s];
  // The landlord's turned-up cards it hasn't played are in its hand
  const kitty = v.kitty && side.L !== v.seat ? v.kitty.filter((c) => !v.played.includes(c)) : [];
  const fits = (seat, c) => !kitty.includes(c) || seat === side.L;
  const per = Math.max(6, Math.floor(budget / top.length));
  const mine = countsOf(v.hand);
  let best = top[0], bestValue = -Infinity;
  for (const cand of top) {
    let total = 0;
    for (let k = 0; k < per; k++) {
      const dealt = determinize(unseen, counts, rng, fits);
      const hands = [0, 1, 2].map((s) => (s === v.seat ? mine.slice() : countsOf(dealt[s] ?? [])));
      const sim = { hands, sizes: v.counts.slice(), turn: v.seat, top: v.top ? { seat: v.top.seat, combo: v.top.combo } : null, passes: v.top ? v.passes : 0 };
      const m = cand.move;
      let w = -1;
      if (m.type === 'play') {
        const c = classify(m.cards);
        for (const x of m.cards) sim.hands[v.seat][rankKey(x)]--;
        sim.sizes[v.seat] -= m.cards.length;
        if (!sim.sizes[v.seat]) w = v.seat;
        else { sim.top = { seat: v.seat, combo: c }; sim.passes = 0; sim.turn = (v.seat + 1) % 3; }
      } else {
        sim.passes++;
        if (sim.passes >= 2) { sim.turn = sim.top.seat; sim.top = null; sim.passes = 0; } else sim.turn = (v.seat + 1) % 3;
      }
      if (w < 0) w = playout(sim, side.L);
      const won = w >= 0 && (side.isL ? w === v.seat : w !== side.L);
      total += won ? 1 : -1;
    }
    const valueOf = total / per + cand.score * 0.02;
    if (valueOf > bestValue) { bestValue = valueOf; best = cand; }
  }
  return best;
}

/** ctx: { level: { mistakes, memory, search }, persona, seed, names } → the move, with a one-line `reason` (for hints) */
export function decide(v, ctx = {}) {
  const level = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const rng = rngFrom(ctx.seed);
  const moves = legalFromView(v);
  if (!moves.length) return null;
  if (v.phase === 'bid') return chooseBid(v, ctx.persona, rng, level.coach ? 0 : level.mistakes);
  if (moves.length === 1) {
    const m = moves[0];
    return { ...m, reason: m.type === 'pass' ? 'Nothing you hold beats it: pass.' : `Your only play: ${what(m.cards)}.` };
  }
  const scored = scoreMoves(v, moves, { persona: ctx.persona, memory: level.memory, rng, names: ctx.names });
  scored.sort((a, b) => b.score - a.score);
  let choice = scored[0];
  // A slip takes a near miss: one of the next choices that scores within SLIP.margin of the best (never a blunder like beating a partner)
  const near = scored.slice(1, 1 + SLIP.choices).filter((x) => x.score > choice.score - SLIP.margin);
  if (level.search > 0 && endgame(v, level.coach ? COACH_SEARCH : HARD)) choice = search(v, scored, level.search, rng) ?? choice;
  else if (level.search > 0 && !level.coach && near.length && choice.score < 100 && P(rng) < SLIP.hard) choice = near[0];
  else if (level.mistakes > 0 && choice.score < 100) {
    // A slip. A beginner (Easy) usually passes when it could have played, or else plays any fitting play without a plan; Normal takes
    // one of its near misses
    const beginner = level.mistakes >= 0.2;
    if (P(rng) < level.mistakes * (beginner ? SLIP.easy : SLIP.normal)) {
      if (beginner) {
        const plays = scored.filter((x) => x.move.type === 'play' && x.score > -2);
        const pass = scored.find((x) => x.move.type === 'pass');
        if (pass && (!plays.length || P(rng) < SLIP.pass)) choice = pass;
        else if (plays.length) choice = plays[randomInt(rng, plays.length)];
      } else if (near.length) choice = near[randomInt(rng, near.length)];
    }
  }
  return { ...choice.move, reason: choice.reason };
}
