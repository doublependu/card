// The Guandan robots. They decide from the view only (what that seat may see). Pure: runs in the worker, the page and Node.
//
// Every robot plans its hand as plays (plan.js, wilds included) and weighs each legal move by the plan it leaves. It leads the weakest
// part of its hand, many-card plays first; follows with plays that fit the plan; keeps its control cards and bombs for when it needs the
// lead back, and runs home with them when only one weak play is left. It plays with its partner: it doesn't beat the partner's play
// unless that takes it out, it feeds a partner who is nearly out with low cards, and it never bombs a partner. It bombs an opponent who
// is about to go out, and leads what a nearly-out opponent can't follow. Tribute: it gives the highest card it must, and gives back the
// card its plan misses least. Personalities tilt these: Volt bombs freely, Gasket holds everything back, Rivet blocks hard.
// Easy forgets what was played and slips often (passing when it could play, or playing without a plan); Normal slips now and then;
// Hard remembers everything and, near the end of a hand, plays each of its best moves out over random deals of the unseen cards (a
// budget of playouts counted in iterations, so the same seed plays the same way however busy the machine is).

import { cardText, cardsText } from '@card/shared/cards/ids.js';
import { rngFrom } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { without } from '@card/shared/rules/combos.js';
import { legalFromView, interpret, describe, isWild, levelKey, partnerOf, sortCards, BJ, RJ } from '../rules/guandan.js';
import { makePlanner, unseenFor, planGroups } from './plan.js';
import { search } from './search.js';

const P = (rng) => rng() / 4294967296;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/**
 * How often each level slips (times its `mistakes`), how far down its list Normal's slips reach, how often an Easy slip is a pass it
 * didn't need, and how often Easy forgets its partner (beats the partner's play). Tuned with npm run balance.
 */
export const SLIP = { easy: 0.9, normal: 1.5, choices: 2, pass: 0.55, partner: 0.35 };
/** Hard searches once its hand is down to `hand` cards or an opponent's to `opp`; Pip's hints search from earlier and never slip */
export const HARD = { hand: 7, opp: 5, width: 3 };
export const COACH_SEARCH = { hand: 9, opp: 6 };
export const COACH_LEVEL = { id: 'coach', mistakes: 0, memory: 1, search: 300, coach: true };

/** The played cards a robot remembers: everything in the round on the table, and the rest with chance `memory` */
export function remembered(v, memory, rng) {
  if (memory >= 1 || !rng) return v.played;
  const recent = new Set(v.log.slice(-8).flatMap((e) => e.cards ?? []));
  return v.played.filter((c) => recent.has(c) || P(rng) < memory);
}

/** Who's who at the table, from a view */
export function seats(v) {
  const me = v.seat, partner = partnerOf(me);
  const opps = [(me + 1) % 4, (me + 3) % 4].filter((s) => !v.out.includes(s));
  const oppCounts = opps.map((s) => v.counts[s]);
  return {
    me, partner, partnerIn: !v.out.includes(partner), pCount: v.out.includes(partner) ? 0 : v.counts[partner], opps,
    minOpp: oppCounts.length ? Math.min(...oppCounts) : 99, maxOpp: oppCounts.length ? Math.max(...oppCounts) : 0,
    next: [1, 2, 3].map((k) => (me + k) % 4).find((s) => !v.out.includes(s))
  };
}

const what = (combo, level, cards) => {
  const d = describe(combo, level, cards);
  if (combo.type === 'single') return combo.rank >= 14 ? `the ${d.toLowerCase()}` : d;
  return d.replace(/^[A-Z][a-z]/, (x) => x.toLowerCase());
};

/** The moves worth weighing: every play when following; when leading, the plan's plays, the lowest of each kind, and those with the lowest card */
function candidates(v, moves, plan) {
  if (v.top) {
    // Full houses: per triple, the two with the lowest pairs
    const fh = new Map();
    return moves.filter((m) => {
      if (m.type !== 'play' || !m.as.startsWith('fullhouse')) return true;
      const k = fh.get(m.as) ?? 0;
      fh.set(m.as, k + 1);
      return k < 2;
    });
  }
  const ids = new Set(plan.plays.map((p) => p.id));
  const low = sortCards(v.hand, v.level)[0];
  const lowest = new Map();
  const out = [];
  for (const m of moves) {
    const kind = m.as.split(':')[0];
    const first = !lowest.has(kind);
    if (first) lowest.set(kind, m);
    if (first || ids.has(m.as) || (m.cards.includes(low) && m.cards.length <= 6 && !m.as.startsWith('fullhouse'))) out.push(m);
  }
  // A plan's full house: the one with the plan's pair, if it's there
  for (const p of plan.plays) {
    if (p.type !== 'fullhouse') continue;
    const pairKey = p.parts?.[1]?.rank;
    const m = moves.find((x) => x.as === p.id && x.cards.filter((c) => levelKey(c, v.level) === pairKey && !isWild(c, v.level)).length >= 1);
    if (m && !out.includes(m)) out.push(m);
  }
  return out;
}

/** Heuristic scores for each move; higher is better. Returns [{ move, score, reason, combo }] */
export function scoreMoves(v, moves, { persona = {}, memory = 1, rng = null, names = null } = {}) {
  const bold = persona.bold ?? 0.5, patient = persona.patient ?? 0.5, careful = persona.careful ?? 0.6, tricky = persona.tricky ?? 0;
  const level = v.level;
  const S = seats(v);
  const name = (s) => names?.[s] ?? (s === S.partner ? 'Your partner' : 'An opponent');
  const unseen = unseenFor(v.hand, remembered(v, memory, rng));
  const planner = makePlanner(level, { unseen, oppMax: S.maxOpp });
  const base = planner.plan(v.hand);
  const total = base.cost;
  const top = v.top;
  const leading = !top;
  const topIsPartner = !!top && top.seat === S.partner;
  const handN = v.hand.length;
  const weak = base.plays.filter((p) => p.ctl < 0.75 && p.type !== 'bomb' && p.type !== 'sflush' && p.type !== 'jokers').length;
  // How hard it holds back control cards: less as the hand shrinks, not at all when an opponent is nearly out or it can run home
  let keep = clamp(0.3 + 0.55 * patient - 0.3 * bold, 0.05, 1) * clamp((handN - 4) / 12, 0, 1);
  if (S.minOpp <= 3) keep = 0; else if (S.minOpp <= 6) keep *= 0.5;
  if (weak <= 1) keep = 0;
  const danger = clamp((7 - S.minOpp) / 6, 0, 1); // an opponent close to going out
  const cands = candidates(v, moves, base);
  const lowSingle = moves.find((m) => m.type === 'play' && m.cards.length === 1);
  const lowPair = moves.find((m) => m.type === 'play' && m.as.startsWith('pair') && !m.cards.some((c) => isWild(c, level)));
  const out = [];
  for (const m of cands) {
    if (m.type === 'pass') {
      let s = 0.05 + 0.1 * patient;
      let reason = 'Pass: nothing beats it without breaking up your hand.';
      if (topIsPartner) { s += 0.6; reason = `Pass: ${name(S.partner) === 'Your partner' ? 'your partner' : name(S.partner)} is winning this round.`; }
      else if (top && v.counts[top.seat] <= 4) { s -= 0.5 * careful * danger; }
      out.push({ move: m, score: s, reason, combo: null });
      continue;
    }
    const combo = interpret(m.cards, level).find((c) => c.id === m.as) ?? interpret(m.cards, level)[0];
    const rest = without(v.hand, m.cards);
    const w = what(combo, level, m.cards);
    if (!rest.length) { out.push({ move: m, score: 100, reason: `Go out with ${w}!`, combo }); continue; }
    const after = planner.plan(rest);
    const gain = total - after.cost;
    const ctl = planner.ctl(combo);
    let s = gain;
    let reason;
    const restStrong = after.plays.every((p) => p.ctl >= 0.8);
    if (leading) {
      s += 0.07 * (m.cards.length - 1);
      s -= ctl * keep * 0.9;
      reason = m.cards.length >= 5 ? `Lead ${w}: many cards gone at once, and hard to follow.` : `Lead ${w}: it’s the weakest part of your hand.`;
      if (combo.bomb) { s -= restStrong ? 0 : 0.7; reason = `Lead ${w}: your bombs and top cards can take you home.`; }
      if (restStrong && ctl >= 0.8) { s += 1.2; reason = `Play your winners: ${w} keeps the lead, and the rest follows.`; }
      if (after.plays.length === 1 && ctl >= 0.6) s += 0.5;
      // An opponent nearly out: lead what they can't follow
      if (S.minOpp <= 3 && combo.size <= S.minOpp && ctl < 0.92) {
        s -= (1.2 - ctl) * careful * 1.4;
        if (combo.size === 1) s += (levelKey(m.cards[0], level) / 15) * careful;
      }
      if (S.minOpp <= 3 && combo.size > S.minOpp) { s += 0.35 * careful; reason = `${name(S.opps.find((x) => v.counts[x] === S.minOpp))} is nearly out: lead ${w}, which a hand that small can’t follow.`; }
      // Feed a partner who's nearly out: low cards they can beat
      if (S.partnerIn && S.pCount <= 2 && S.minOpp > 3) {
        if (S.pCount === 1 && m === lowSingle) { s += 0.9; reason = `Your partner has one card: lead ${w}, low, to help them out.`; }
        if (S.pCount === 2 && (m === lowPair || (!lowPair && m === lowSingle))) { s += 0.7; reason = `Your partner has two cards: lead ${w}, low, to help them out.`; }
      }
      if (tricky && rng && P(rng) < tricky * 0.25) s += P(rng) * 0.4;
    } else if (topIsPartner) {
      s -= 1.6;
      if (combo.bomb) s -= 2;
      reason = `Beat your partner with ${w}? Only to go out: let their play stand.`;
    } else {
      s += 0.3 * ctl;
      s -= ctl * keep;
      reason = gain > 0.3 ? `Beat it with ${w}: it fits the plan for your hand.` : `Beat it with ${w}.`;
      if (ctl > 0.92 && !combo.bomb) reason = `Take the lead with ${w}: nothing left out there beats it but a bomb.`;
      const topCount = v.counts[top.seat];
      if (combo.bomb) {
        s += 0.15 * bold - 0.25;
        reason = `Bomb with ${w}: take the lead back.`;
        if (topCount <= 5 || S.minOpp <= 3) { s += (0.4 + 1.1 * danger) * (0.6 + careful * 0.6); reason = `Bomb with ${w}: ${name(top.seat)} is close to going out.`; }
        if (after.cost <= 1.3 || restStrong) { s += 0.9; reason = `Bomb with ${w}: then your hand can run home.`; }
        if (top.combo.bomb) s -= 0.15;
      } else if (topCount <= 4 || S.minOpp <= 3) {
        s += 0.5 * careful + 0.4 * danger;
        reason = `Beat it with ${w}: ${name(top.seat)} is close to going out.`;
      }
      if (gain < -0.25 && !combo.bomb) reason = `Beat it with ${w}, though it breaks up your hand.`;
    }
    s -= levelKey(m.cards[m.cards.length - 1], level) / 4000;
    out.push({ move: m, score: s, reason, combo });
  }
  return { scored: out, planner, plan: base };
}

/** Tribute: the highest card it must give (one that's in no straight flush if it can choose); a card back that the plan misses least */
function tributeChoice(v, moves, memory, rng) {
  const t = v.tribute;
  if (t.step !== 'return') return { ...moves[0], reason: `Tribute: your highest card, ${cardText(moves[0].card)}.` };
  const unseen = unseenFor(v.hand, remembered(v, memory, rng));
  const planner = makePlanner(v.level, { unseen });
  const base = planner.plan(v.hand).cost;
  let best = null;
  for (const m of moves) {
    if (isWild(m.card, v.level) && moves.length > 1) continue;
    const cost = planner.plan(without(v.hand, [m.card])).cost - base;
    // A low card, a high cost: prefer giving low cards
    const s = -cost - levelKey(m.card, v.level) / 60;
    if (!best || s > best.s) best = { m, s };
  }
  return { ...best.m, reason: `Give back ${cardText(best.m.card)}: your hand misses it least.` };
}

/** ctx: { level: { mistakes, memory, search }, persona, seed, names } → the move, with a one-line `reason` (for hints) */
export function decide(v, ctx = {}) {
  const level = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const rng = rngFrom(ctx.seed);
  const moves = legalFromView(v);
  if (!moves.length) return null;
  if (v.phase === 'tribute') return tributeChoice(v, moves, level.memory ?? 1, rng);
  if (moves.length === 1) {
    const m = moves[0];
    return { ...m, reason: m.type === 'pass' ? 'Nothing you hold beats it: pass.' : `Your only play: ${cardsText(m.cards)}.` };
  }
  const { scored } = scoreMoves(v, moves, { persona: ctx.persona, memory: level.memory, rng, names: ctx.names });
  scored.sort((a, b) => b.score - a.score);
  let choice = scored[0];
  const S = seats(v);
  const w = level.coach ? COACH_SEARCH : HARD;
  if (level.search > 0 && choice.score < 100 && (v.hand.length <= w.hand || S.minOpp <= w.opp)) {
    const found = search(v, scored, level.search, rng, { width: HARD.width }) ?? choice;
    if (found !== choice) {
      const m = found.move;
      choice = { ...found, reason: m.type === 'pass' ? 'Pass: playing the hand out from here, holding back gives your team the better chance.' : `${v.top ? 'Play' : 'Lead'} ${what(found.combo, v.level, m.cards)}: playing the hand out from here, it gives your team the best chance.` };
    }
  } else if (level.mistakes > 0 && choice.score < 100) {
    // A slip. A beginner (Easy) usually passes when it could have played, or plays any play that fits, or forgets its partner;
    // Normal takes one of its next few choices
    const beginner = level.mistakes >= 0.2;
    if (P(rng) < level.mistakes * (beginner ? SLIP.easy : SLIP.normal)) {
      if (beginner) {
        const plays = scored.filter((x) => x.move.type === 'play' && !x.combo?.bomb);
        const pass = scored.find((x) => x.move.type === 'pass');
        if (pass && v.top?.seat !== S.partner && (!plays.length || P(rng) < SLIP.pass)) choice = pass;
        else if (plays.length && (v.top?.seat !== S.partner || P(rng) < SLIP.partner)) choice = plays[randomInt(rng, plays.length)];
      } else if (scored.length > 1) choice = scored[1 + randomInt(rng, Math.min(SLIP.choices, scored.length - 1))];
    }
  }
  return { ...choice.move, reason: choice.reason };
}

/** Group: the hand arranged as the plays a robot would make of it */
export function groupHand(hand, level, played = []) {
  const planner = makePlanner(level, { unseen: unseenFor(hand, played) });
  return planGroups(hand, level, planner);
}

export { BJ, RJ };
