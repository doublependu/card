// The Big Two robots. They decide from the view only (what that seat may see). Pure: runs in the worker, the page and Node.
//
// Every robot plans its hand as plays (plan.js) and weighs each legal move by the plan it leaves: it leads the weakest part of its hand,
// five-card hands first; follows with plays that fit the plan rather than breaking pairs and straights; keeps its control cards (2s, the
// top single, big five-card hands) for when it needs the lead back, and plays them first once only one weak play is left; and when an
// opponent is down to one card it stops leading singles, or leads and plays its highest single to block. It counts the 2s and aces
// played (plan.js judges control against the cards it hasn't seen). Personalities tilt these: Gasket hangs on to its 2s, Volt spends
// them early, Rivet blocks hard. Easy forgets what was played and slips often; Normal slips now and then; Hard remembers everything
// and, near the end of a hand, plays each candidate out over random deals of the unseen cards (a budget of playouts counted in
// iterations, so the same seed plays the same way however busy the machine is).

import { cardText, cardsText } from '@card/shared/cards/ids.js';
import { rngFrom, determinize } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { legalFromView, classify, beats, allPlays, describe, value, rankKey, penalty, byValue } from '../rules/bigtwo.js';
import { makePlanner, unseenFor } from './plan.js';

const P = (rng) => rng() / 4294967296;
/**
 * How often each level slips (times its `mistakes`), how far down its list Normal's slips reach, and how often an Easy slip is a pass it
 * didn't need (a beginner unsure what beats the table). Tuned with npm run balance.
 */
export const SLIP = { easy: 1, normal: 3.7, choices: 2, pass: 0.8 };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** The played cards a robot remembers: everything on the table this round, and the rest with chance `memory` */
export function remembered(v, memory, rng) {
  if (memory >= 1 || !rng) return v.played;
  const recent = new Set(v.log.slice(-6).flatMap((e) => e.cards ?? []));
  return v.played.filter((c) => recent.has(c) || P(rng) < memory);
}

/** Who's who: opponents still in, the smallest and largest opposing hands, and the name for the closest one */
function table(v) {
  const others = [];
  for (let s = 0; s < v.n; s++) if (s !== v.seat && !v.out.includes(s)) others.push(s);
  const counts = others.map((s) => v.counts[s]);
  const minOpp = Math.min(...counts), maxOpp = Math.max(...counts);
  return { others, minOpp, maxOpp, low: others.find((s) => v.counts[s] === minOpp) };
}

const what = (cards) => { const c = classify(cards); return c?.size === 1 ? cardText(cards[0]) : describe(c).replace(/^./, (x) => x.toLowerCase()); };

/** Heuristic scores for each move; higher is better. Returns [{ move, score, reason }] */
export function scoreMoves(v, moves, { persona = {}, memory = 1, rng = null, names = null } = {}) {
  const bold = persona.bold ?? 0.5, patient = persona.patient ?? 0.5, careful = persona.careful ?? 0.6, tricky = persona.tricky ?? 0;
  const { minOpp, maxOpp, low } = table(v);
  const who = names?.[low] ?? 'An opponent';
  const unseen = unseenFor(v, remembered(v, memory, rng));
  const planner = makePlanner(v.hand, { unseen, maxOpp });
  const plan = planner.plan();
  const total = plan.cost;
  const weak = plan.plays.filter((p) => p.control < 0.6);
  const handN = v.hand.length;
  // How hard it holds back its control cards: less as the hand shrinks, not at all when someone's nearly out or it can run home
  let keep = clamp(0.35 + 0.6 * patient - 0.3 * bold, 0.1, 1) * clamp((handN - 3) / 8, 0, 1);
  if (minOpp <= 1) keep = 0; else if (minOpp <= 3) keep *= 0.35;
  if (weak.length <= 1) keep = 0;
  const leading = !v.top;
  const inPlan = (cards) => plan.plays.some((p) => p.cards.length === cards.length && p.cards.every((c) => cards.includes(c)));
  return moves.map((m) => {
    if (m.type === 'pass') {
      const top = v.top;
      const best = plan.plays.filter((p) => top && p.combo.size === top.combo.size && beats(p.combo, top.combo) && p.control > 0.6);
      const reason = best.length ? `Pass: keep ${what(best[best.length - 1].cards)} for when you need the lead back.` : 'Pass: nothing beats it without breaking up your hand.';
      return { move: m, score: 0.05 + 0.1 * patient, reason };
    }
    const info = planner.info(m.cards);
    const combo = info.combo;
    const ctl = info.control;
    const rest = handN - m.cards.length;
    const gain = total - planner.costWithout(m.cards);
    let s = gain;
    let reason = '';
    // Cards shed count for themselves when someone may go out soon: each one left is a penalty point (two from ten cards up)
    const urgency = clamp((7 - minOpp) / 6, 0, 1);
    s += m.cards.length * (0.08 + 0.22 * urgency);
    if (handN >= 10 && rest < 10) s += 0.6 * urgency;
    if (rest === 0) return { move: m, score: 100, reason: `Go out with ${what(m.cards)}!` };
    if (leading) {
      s += [0, 0, 0.12, 0.2, 0, 0.45][combo.size];
      s -= ctl * keep * 1.1;
      reason = combo.size === 5 ? `Lead ${what(m.cards)}: five cards gone at once, and hard to follow.` : `Lead ${what(m.cards)}: it’s the weakest part of your hand.`;
      if (weak.length <= 1 && ctl > 0.9) { s += 1.5; reason = `Play your winners first: ${what(m.cards)} takes the lead back, then your last play goes out.`; }
      if (minOpp === 1) {
        if (combo.size === 1 && ctl < 0.99) { s -= 1.4 * careful; s += (value(m.cards[0]) / 51) * 1.2 * careful; reason = `${who} has one card left: lead your highest single, or better, more than one card.`; }
        else if (combo.size > 1) { s += 0.4 * careful; reason = `${who} has one card left: lead ${what(m.cards)}, which a single can’t beat.`; }
      } else if (minOpp === 2 && combo.size === 2 && ctl < 0.9) s -= 0.5 * careful;
      if (tricky && rng && P(rng) < tricky * 0.25) s += P(rng) * 0.6;
    } else {
      s += ctl * 0.5;
      s -= ctl * keep * 1.3;
      reason = inPlan(m.cards) ? `Beat it with ${what(m.cards)}: it fits the plan for your hand.` : `Beat it with ${what(m.cards)}.`;
      if (ctl > 0.95) reason = `Take the lead with ${what(m.cards)}: nothing left out there beats it.`;
      if (minOpp <= 2) {
        s += 0.6 * careful + ctl * 0.8 * careful;
        if (minOpp === 1 && combo.size === 1) { s += (value(m.cards[0]) / 51) * 1.5 * careful; reason = `Block: ${who.toLowerCase() === 'an opponent' ? 'an opponent has' : `${who} has`} one card, so beat it high with ${what(m.cards)}.`; }
      }
      if (gain < -0.2) reason = `Beat it with ${what(m.cards)}, though it breaks up your hand.`;
    }
    s -= value(m.cards[m.cards.length - 1]) / 5000;
    return { move: m, score: s, reason };
  });
}

// --- Hard: playouts over random deals of the unseen cards ---

/** A quick player for the playouts: lead the lowest rank's set (or go out), follow with the lowest play that beats, block a last card */
function quickMove(hand, top, oppMin) {
  if (!top) {
    const all = classify(hand);
    if (all) return { cards: hand.slice(), combo: all };
    if (oppMin === 1) {
      const groups = sets(hand).filter((g) => g.length >= 2);
      if (groups.length) { const g = groups[0].slice(0, Math.min(3, groups[0].length)); return { cards: g, combo: classify(g) }; }
      const c = hand[hand.length - 1];
      return { cards: [c], combo: classify([c]) };
    }
    const g = sets(hand)[0];
    const cards = g.slice(0, g.length >= 4 ? 2 : g.length);
    return { cards, combo: classify(cards) };
  }
  const k = top.size;
  if (k === 1) {
    const counts = rankCounts(hand);
    const beat = hand.filter((c) => value(c) > top.key);
    if (!beat.length) return null;
    const c = oppMin === 1 ? beat[beat.length - 1] : (beat.find((x) => counts[rankKey(x)] === 1) ?? beat[0]);
    return { cards: [c], combo: classify([c]) };
  }
  if (k === 2 || k === 3) {
    for (const g of sets(hand)) {
      if (g.length < k) continue;
      const cards = g.slice(g.length - k);
      const combo = classify(cards);
      if (beats(combo, top)) return { cards, combo };
    }
    return null;
  }
  if (hand.length < 5) return null;
  for (const p of allPlays(hand, 5)) if (beats(p.combo, top)) return p;
  return null;
}

const rankCounts = (hand) => { const a = new Array(13).fill(0); for (const c of hand) a[rankKey(c)]++; return a; };
/** The hand (sorted low to high) as runs of one rank, lowest first */
function sets(hand) {
  const out = [];
  for (const c of hand) {
    const last = out[out.length - 1];
    if (last && rankKey(last[0]) === rankKey(c)) last.push(c); else out.push([c]);
  }
  return out;
}

/** Plays a hand out from `sim` with quickMove for everyone; returns the winner's seat */
function playout(sim, maxTurns = 200) {
  const n = sim.hands.length;
  for (let t = 0; t < maxTurns; t++) {
    const seat = sim.turn;
    let oppMin = 99;
    for (let s = 0; s < n; s++) if (s !== seat) oppMin = Math.min(oppMin, sim.hands[s].length);
    const play = quickMove(sim.hands[seat], sim.top?.combo ?? null, oppMin);
    const w = step(sim, seat, play);
    if (w >= 0) return w;
  }
  return -1;
}

/** One move in a playout (null passes); returns the winner's seat when the hand ends, else -1 */
function step(sim, seat, play) {
  const n = sim.hands.length;
  if (play) {
    const h = sim.hands[seat];
    sim.hands[seat] = h.filter((c) => !play.cards.includes(c));
    if (!sim.hands[seat].length) return seat;
    sim.top = { seat, combo: play.combo };
    sim.passes = 0;
  } else {
    if (!sim.top) return -1;
    sim.passes++;
    sim.passed[seat] = true;
  }
  // The next to act, skipping those who've passed when passing is final; back to the top player ends the round
  let next = seat;
  for (let k = 0; k < n; k++) {
    next = (next + 1) % n;
    if (sim.passFinal && sim.top && sim.passed[next] && next !== sim.top.seat) continue;
    break;
  }
  if (sim.top && (next === sim.top.seat || (!sim.passFinal && sim.passes >= n - 1))) {
    sim.turn = sim.top.seat;
    sim.top = null;
    sim.passes = 0;
    sim.passed.fill(false);
    return -1;
  }
  sim.turn = next;
  return -1;
}

/** Is it late enough in the hand for Hard to search? */
export const endgame = (v, w = HARD) => v.hand.length <= w.hand || table(v).minOpp <= w.opp;
/**
 * Hard searches when its hand is down to `hand` cards or an opponent's to `opp`, and before that takes its second choice now and then
 * (`slip`), which keeps it in the plan's balance band (npm run balance). Pip's hints (`level.coach`) never slip and search from earlier.
 */
export const HARD = { hand: 4, opp: 1, slip: 0.3 };
export const COACH_SEARCH = { hand: 8, opp: 4 };
/** Pip's level for hints (and the learner strategy): Hard's memory and search, no slips */
export const COACH_LEVEL = { id: 'coach', mistakes: 0, memory: 1, search: 240, coach: true };

/** Hard's look-ahead: the best few moves, each played out over random deals of what it can't see */
function search(v, scored, budget, rng) {
  const top = scored.slice().sort((a, b) => b.score - a.score).slice(0, 4);
  if (top.length < 2 || top[0].score >= 100) return top[0];
  const unseen = unseenFor(v);
  const counts = {};
  for (let s = 0; s < v.n; s++) if (s !== v.seat) counts[s] = v.counts[s];
  const spare = v.spare && v.spare.to !== v.seat && !v.played.includes(v.spare.card) ? v.spare : null;
  const fits = (seat, c) => !spare || c !== spare.card || seat === spare.to;
  const per = Math.max(6, Math.floor(budget / top.length));
  let best = top[0], bestValue = -Infinity;
  for (const cand of top) {
    let total = 0;
    for (let k = 0; k < per; k++) {
      const dealt = determinize(unseen, counts, rng, fits);
      const hands = Array.from({ length: v.n }, (_, s) => (s === v.seat ? v.hand.slice() : (dealt[s] ?? []).sort(byValue)));
      const sim = {
        hands, turn: v.seat, passFinal: !!v.options.passFinal, passes: 0, passed: v.passed.slice(),
        top: v.top ? { seat: v.top.seat, combo: v.top.combo } : null
      };
      // The passes already made this round count towards its end
      if (v.top) for (let s = (v.top.seat + 1) % v.n; s !== v.seat; s = (s + 1) % v.n) sim.passes++;
      const m = cand.move;
      const play = m.type === 'play' ? { cards: m.cards, combo: classify(m.cards) } : null;
      let w = step(sim, v.seat, play);
      if (w < 0) w = playout(sim);
      total += w === v.seat ? 1 : -penalty(sim.hands[v.seat].length) / 13;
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
  if (moves.length === 1) {
    const m = moves[0];
    return { ...m, reason: m.type === 'pass' ? 'Nothing you hold beats it: pass.' : `Your only play: ${cardsText(m.cards)}.` };
  }
  const scored = scoreMoves(v, moves, { persona: ctx.persona, memory: level.memory, rng, names: ctx.names });
  scored.sort((a, b) => b.score - a.score);
  let choice = scored[0];
  if (level.search > 0 && endgame(v, level.coach ? COACH_SEARCH : HARD)) choice = search(v, scored, level.search, rng) ?? choice;
  else if (level.search > 0 && !level.coach && scored.length > 1 && choice.score < 100 && P(rng) < HARD.slip) choice = scored[1];
  else if (level.mistakes > 0 && choice.score < 100) {
    // A slip. A beginner (Easy) usually passes when it could have played, or else plays any card or set that fits, without a plan;
    // Normal takes one of its next few choices
    const beginner = level.mistakes >= 0.2;
    if (P(rng) < level.mistakes * (beginner ? SLIP.easy : SLIP.normal)) {
      if (beginner) {
        const plays = scored.filter((x) => x.move.type === 'play');
        const pass = scored.find((x) => x.move.type === 'pass');
        if (pass && (!plays.length || P(rng) < SLIP.pass)) choice = pass;
        else if (plays.length) choice = plays[randomInt(rng, plays.length)];
      } else if (scored.length > 1) choice = scored[1 + randomInt(rng, Math.min(SLIP.choices, scored.length - 1))];
    }
  }
  return { ...choice.move, reason: choice.reason };
}
