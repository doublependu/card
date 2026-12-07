// Hard's look-ahead near the end of a hand: each of its best few moves played out over random deals of the cards it can't see, with a
// quick player for all four seats, and scored by how the hand ends for its team (levels won or lost). Pure: runs in the worker and Node.
//
// The playouts work on rank counts in level order (0-12, the level 13, the jokers 14 and 15; a wild counts as a level card) and know
// singles, pairs, triples and bombs; any other play on the table can only be bombed. The budget is in playouts, never milliseconds.

import { determinize } from '@card/shared/bots/tools.js';
import { levelKey } from '../rules/guandan.js';
import { unseenFor } from './plan.js';

const partner = (s) => (s + 2) % 4;
const team = (s) => s % 2;

/** A hand as counts by level-order key */
function countsOf(cards, level) {
  const c = new Array(16).fill(0);
  for (const x of cards) c[levelKey(x, level)]++;
  return c;
}

const bombPower = (n, k) => (n === 4 ? 0 : n === 5 ? 1 : n - 3) * 20 + k;

/** A real combo as a playout combo */
function simCombo(combo) {
  if (combo.type === 'single' || combo.type === 'pair' || combo.type === 'triple') return { type: combo.type, k: combo.rank, n: combo.size, bomb: false, power: combo.rank };
  if (combo.bomb) return { type: 'bomb', k: combo.rank, n: combo.size, bomb: true, power: combo.power };
  return { type: 'other', k: combo.rank, n: combo.size, bomb: false, power: -1 };
}

const SET = ['', 'single', 'pair', 'triple'];

/** The quick player's move: a { type, k, n, bomb, power } and the counts it takes, or null to pass */
function quick(sim, seat) {
  const c = sim.hands[seat];
  const left = c.reduce((a, b) => a + b, 0);
  const top = sim.top;
  const opps = [(seat + 1) % 4, (seat + 3) % 4].filter((s) => !sim.out.includes(s));
  const oppMin = Math.min(99, ...opps.map((s) => sim.size[s]));
  const set = (k, n) => (n >= 4 ? { type: 'bomb', k, n, bomb: true, power: bombPower(n, k) } : { type: SET[n], k, n, bomb: false, power: k });
  if (!top) {
    // All one rank: out at once
    for (let k = 0; k < 16; k++) if (c[k] === left && (k < 14 || left <= 2)) return { play: set(k, left), take: [[k, left]] };
    // Lead the lowest set that isn't a bomb (a set bigger than a nearly-out opponent's hand if there is one)
    let pick = -1;
    for (let k = 0; k < 16; k++) {
      if (!c[k] || c[k] >= 4) continue;
      if (k >= 14 && c[k] === 2) { if (pick < 0) pick = k; continue; }
      if (oppMin <= 2 && c[k] <= oppMin && pick >= 0) continue;
      if (pick < 0 || (oppMin <= 2 && c[pick] <= oppMin && c[k] > oppMin)) pick = k;
      if (oppMin > 2) break;
    }
    if (pick < 0) for (let k = 0; k < 14; k++) if (c[k] >= 4) { pick = k; break; }
    if (pick < 0) for (let k = 15; k >= 0; k--) if (c[k]) { pick = k; break; }
    const n = pick >= 14 ? Math.min(2, c[pick]) : c[pick];
    return { play: set(pick, n), take: [[pick, n]] };
  }
  const goingOut = (n) => n === left;
  const fromPartner = top.seat === partner(seat);
  if (top.type !== 'other' && !top.bomb) {
    const n = top.n;
    // The lowest set of exactly n that beats, else one broken from a bigger (not a bomb)
    let found = -1;
    for (let k = top.k + 1; k < 16 && found < 0; k++) if (c[k] === n && (k < 14 || n <= 2)) found = k;
    for (let k = top.k + 1; k < 14 && found < 0; k++) if (c[k] > n && c[k] < 4) found = k;
    if (found >= 0 && (!fromPartner || goingOut(n))) return { play: set(found, n), take: [[found, n]] };
  }
  if (fromPartner) return null;
  // Bomb an opponent who's nearly out (or to go out)
  const urgent = sim.size[top.seat] <= 4 || oppMin <= 3;
  if (!urgent) return null;
  let bomb = null;
  for (let k = 0; k < 14; k++) {
    if (c[k] < 4) continue;
    const b = set(k, c[k]);
    if ((!top.bomb || b.power > top.power) && (!bomb || b.power < bomb.play.power)) bomb = { play: b, take: [[k, c[k]]] };
  }
  if (!bomb && c[14] === 2 && c[15] === 2) bomb = { play: { type: 'bomb', k: 0, n: 4, bomb: true, power: 999 }, take: [[14, 2], [15, 2]] };
  return bomb;
}

/** One move in a playout (null passes); true when the hand is over */
function step(sim, seat, move) {
  if (move) {
    for (const [k, m] of move.take) sim.hands[seat][k] -= m;
    sim.size[seat] -= move.play.n;
    sim.top = { ...move.play, seat };
    sim.passes = 0;
    if (sim.size[seat] === 0) {
      sim.out.push(seat);
      if (sim.out.includes(partner(seat))) return true;
    }
  } else sim.passes++;
  const inPlay = (s) => !sim.out.includes(s);
  const others = [0, 1, 2, 3].filter((s) => s !== sim.top.seat && inPlay(s)).length;
  if (sim.passes >= others) {
    const w = sim.top.seat;
    sim.turn = inPlay(w) ? w : inPlay(partner(w)) ? partner(w) : [1, 2, 3].map((k) => (w + k) % 4).find(inPlay);
    sim.top = null;
    sim.passes = 0;
    return false;
  }
  let next = seat;
  do next = (next + 1) % 4; while (!inPlay(next));
  sim.turn = next;
  return false;
}

/** Plays the hand out; the levels my team wins (or, negative, loses) */
function playout(sim, me, gainFor, maxSteps = 300) {
  for (let t = 0; t < maxSteps; t++) {
    const seat = sim.turn;
    if (step(sim, seat, quick(sim, seat))) break;
  }
  const order = [...sim.out, ...[0, 1, 2, 3].filter((s) => !sim.out.includes(s))];
  const first = order[0];
  const finish = order.indexOf(partner(first)) + 1;
  const g = gainFor(finish);
  // Not finished in time (shouldn't happen): call it even
  if (!sim.out.length) return 0;
  return team(first) === team(me) ? g : -g;
}

/**
 * The best of `cands` ([{ move, score, combo }], best first) by playouts: `budget` in all, split between the top few. Returns the chosen
 * candidate.
 */
export function search(v, cands, budget, rng, { width = 3 } = {}) {
  const top = cands.slice(0, width);
  if (top.length < 2) return top[0];
  const level = v.level;
  const unseen = unseenFor(v.hand, v.played);
  const counts = {};
  for (let s = 0; s < 4; s++) if (s !== v.seat && v.counts[s] > 0) counts[s] = v.counts[s];
  const jump = v.options?.jump ?? 3;
  const gainFor = (finish) => (finish === 2 ? jump : finish === 3 ? 2 : 1);
  const per = Math.max(8, Math.floor(budget / top.length));
  let best = top[0], bestValue = -Infinity;
  const mine = countsOf(v.hand, level);
  for (const cand of top) {
    let total = 0;
    for (let k = 0; k < per; k++) {
      const dealt = determinize(unseen, counts, rng);
      const hands = [0, 1, 2, 3].map((s) => (s === v.seat ? mine.slice() : countsOf(dealt[s] ?? [], level)));
      const sim = {
        hands, size: v.counts.slice(), out: v.out.slice(), turn: v.seat, passes: 0,
        top: v.top ? { ...simCombo(v.top.combo), seat: v.top.seat } : null
      };
      // The passes already made this round count towards its end
      if (v.top) for (let s = (v.top.seat + 1) % 4; s !== v.seat; s = (s + 1) % 4) if (!sim.out.includes(s)) sim.passes++;
      const m = cand.move;
      let move = null;
      if (m.type === 'play') {
        const take = new Map();
        for (const c of m.cards) { const key = levelKey(c, level); take.set(key, (take.get(key) ?? 0) + 1); }
        move = { play: simCombo(cand.combo), take: [...take.entries()] };
      }
      const done = step(sim, v.seat, move);
      total += done ? playout(sim, v.seat, gainFor, 0) : playout(sim, v.seat, gainFor);
    }
    const value = total / per + cand.score * 0.03;
    if (value > bestValue) { bestValue = value; best = cand; }
  }
  return best;
}

