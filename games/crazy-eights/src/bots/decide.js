// The Crazy Eights robots. They decide from the view only (what that seat may see). Pure: runs in the worker, the page and Node.
//
// Every robot: name the suit it holds most of; keep its 8s for when it's stuck (or for stopping a player about to go out); remember which
// suits each player has drawn on (they're likely out of them); race a player with one card left by changing the suit to one they lack;
// shed high cards when someone is close to going out. Personalities tilt these: Gasket hangs on to 8s, Volt throws them early.
// Easy forgets most of what it saw and slips; Hard remembers everything and looks ahead: each candidate move is played out over random
// deals of the unseen cards, a budget of playouts counted in iterations (so the same seed plays the same way however busy the machine).

import { rankOf, suitOf, packs, SUIT_NAMES, cardText } from '@card/shared/cards/ids.js';
import { rngFrom } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { EIGHT, QUEEN, ACE, TWO, cardPoints, playable } from '../rules/eights.js';

/** The legal moves from a view (the same as the rules' legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  const moves = [];
  const cards = v.drawn !== null && v.options.draw === 'one' ? [v.drawn] : v.hand;
  for (const c of cards) {
    if (!playable(c, v)) continue;
    if (rankOf(c) === EIGHT && v.pending === 0) for (let s = 0; s < 4; s++) moves.push({ type: 'play', seat: v.seat, card: c, suit: s });
    else moves.push({ type: 'play', seat: v.seat, card: c });
  }
  if (v.drawn !== null) moves.push({ type: 'pass', seat: v.seat });
  else if (v.stockCount + v.discardCount > 1 || v.pending > 0) moves.push({ type: 'draw', seat: v.seat });
  else if (!moves.length) moves.push({ type: 'pass', seat: v.seat });
  return moves;
}

/** Suits each player seems to lack: they drew rather than play while it was the suit to follow (remembered with `memory`) */
export function voids(v, memory = 1, rng = null) {
  const out = Array.from({ length: v.n }, () => new Set());
  for (const e of v.log) {
    if (e.type !== 'draw' || e.seat === v.seat) continue;
    if (memory < 1 && rng && rng() / 4294967296 > memory) continue;
    out[e.seat].add(e.suit);
  }
  // A suit they played since isn't void any more
  for (const e of v.log) if (e.type === 'play' && rankOf(e.card) !== EIGHT) out[e.seat].delete(suitOf(e.card));
  return out;
}

const nextSeat = (v, seat, steps = 1) => (((seat + v.dir * steps) % v.n) + v.n) % v.n;

/** The best suit to name with an 8: the one held most (not counting 8s), then the one the next player seems to lack */
export function bestSuit(hand, exclude = -1, lacks = new Set()) {
  let best = 0, bestScore = -Infinity;
  for (let s = 0; s < 4; s++) {
    const mine = hand.filter((c) => c !== exclude && rankOf(c) !== EIGHT && suitOf(c) === s);
    const score = mine.length * 3 + mine.reduce((a, c) => a + cardPoints(c), 0) * 0.05 + (lacks.has(s) ? 2.5 : 0);
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

/** Heuristic scores for each move; higher is better. Returns [{ move, score, reason }]. */
export function scoreMoves(v, moves, { persona = {}, memory = 1, rng = null } = {}) {
  const bold = persona.bold ?? 0.5, patient = persona.patient ?? 0.5, careful = persona.careful ?? 0.6;
  const lacks = voids(v, memory, rng);
  const nxt = nextSeat(v, v.seat);
  const danger = Math.min(...v.counts.map((c, s) => (s === v.seat ? 99 : c)));
  const nextLow = v.counts[nxt] <= 2;
  const suitCount = (s, without = -1) => v.hand.filter((c) => c !== without && suitOf(c) === s && rankOf(c) !== EIGHT).length;
  const nonEightPlays = moves.filter((m) => m.type === 'play' && rankOf(m.card) !== EIGHT).length;
  return moves.map((m) => {
    if (m.type === 'draw') {
      // Only worth it to hold an 8 back while nobody is close to going out
      const onlyEights = moves.every((x) => x.type !== 'play' || rankOf(x.card) === EIGHT);
      const s = onlyEights && danger > 2 ? -2 + patient * 6 - bold * 3 : -10;
      return { move: m, score: s, reason: 'Nothing worth playing: draw.' };
    }
    if (m.type === 'pass') {
      const keep = v.drawn !== null && rankOf(v.drawn) === EIGHT && danger > 2 ? patient * 4 : -6;
      return { move: m, score: keep, reason: 'Keep it for later.' };
    }
    const c = m.card, r = rankOf(c), s = suitOf(c);
    let score = 10, reason = '';
    if (r === EIGHT) {
      const named = m.suit;
      score = 2 + bold * 4 - patient * 3;
      if (!nonEightPlays) { score += 8; reason = `Stuck otherwise: play the 8 and name ${SUIT_NAMES[named]}.`; }
      if (danger <= 1) score += 6 * careful;
      score += suitCount(named, c) * 2.2;
      if (lacks[nxt].has(named)) score += nextLow ? 5 * careful : 1.5;
      if (named !== bestSuit(v.hand, c, lacks[nxt])) score -= 3;
      if (v.hand.length === 1) score += 30;
      reason ||= `Play the 8 and name ${SUIT_NAMES[named]}, your longest suit.`;
      return { move: m, score, reason };
    }
    // A plain card: stay where you're long, change to where they're short, shed points when someone is close
    const after = suitCount(s, c);
    score += after * 1.8;
    reason = after >= 2 ? `Play ${cardText(c)}: you have more ${SUIT_NAMES[s]}.` : `Play ${cardText(c)}.`;
    if (danger <= 2) { score += cardPoints(c) * 0.25 * careful; }
    if (lacks[nxt].has(s)) { score += nextLow ? 6 * careful : 2; reason = `Play ${cardText(c)}: the next player seems to be out of ${SUIT_NAMES[s]}.`; }
    // A card changing the suit to one you lack is bad unless you have its rank again
    if (!after && v.hand.filter((x) => rankOf(x) === r && x !== c).length === 0 && v.hand.length > 2) score -= 1.5;
    if (v.options.party) {
      if (r === QUEEN || r === TWO || (r === ACE && v.n === 2)) score += nextLow ? 5 : 1.2;
      if (r === TWO && v.pending > 0) score += 20;
    }
    if (v.hand.length === 1) score += 30;
    return { move: m, score, reason };
  });
}

/** A light simulation for Hard's playouts: mutates its own state; every player uses the plain heuristic */
function playout(sim, me, rng, maxTurns = 120) {
  for (let t = 0; t < maxTurns; t++) {
    const seat = sim.turn;
    const v = {
      seat, n: sim.n, options: sim.options, hand: sim.hands[seat], counts: sim.hands.map((h) => h.length), top: sim.discard[sim.discard.length - 1],
      suit: sim.suit, discard: sim.discard, discardCount: sim.discard.length, stockCount: sim.stock.length, turn: seat, dir: sim.dir,
      pending: sim.pending, drawn: sim.drawn, over: false, log: []
    };
    const moves = legalFromView(v);
    if (!moves.length) return -1;
    let best = moves[0], bestS = -Infinity;
    for (const x of scoreMoves(v, moves)) if (x.score > bestS) { bestS = x.score; best = x.move; }
    const res = step(sim, best, rng);
    if (res >= 0) return res;
  }
  return -1;
}

/** One move in the simulation; returns the winner's seat when the hand ends, else -1 */
function step(sim, m, rng) {
  const seat = m.seat;
  const nxt = (k = 1) => (((seat + sim.dir * k) % sim.n) + sim.n) % sim.n;
  const draw = () => {
    if (!sim.stock.length && sim.discard.length > 1) {
      const top = sim.discard.pop();
      sim.stock = sim.discard;
      for (let i = sim.stock.length - 1; i > 0; i--) { const j = randomInt(rng, i + 1); [sim.stock[i], sim.stock[j]] = [sim.stock[j], sim.stock[i]]; }
      sim.discard = [top];
    }
    if (!sim.stock.length) return null;
    const c = sim.stock.pop();
    sim.hands[seat].push(c);
    return c;
  };
  if (m.type === 'play') {
    sim.hands[seat] = sim.hands[seat].filter((c) => c !== m.card);
    sim.discard.push(m.card);
    const r = rankOf(m.card);
    sim.suit = r === EIGHT ? m.suit : suitOf(m.card);
    sim.drawn = null;
    if (!sim.hands[seat].length) return seat;
    let k = 1;
    if (sim.options.party) {
      if (r === QUEEN || (r === ACE && sim.n === 2)) k = 2;
      else if (r === ACE) sim.dir = -sim.dir;
      if (r === TWO) sim.pending += 2;
    }
    sim.turn = nxt(k);
    return -1;
  }
  if (m.type === 'draw') {
    if (sim.pending > 0) {
      for (let k = 0; k < sim.pending; k++) draw();
      sim.pending = 0;
      sim.turn = nxt();
      return -1;
    }
    const c = draw();
    if (c !== null && playable(c, sim)) { sim.drawn = c; return -1; }
    if (c !== null && sim.options.draw === 'until') return -1;
    sim.drawn = null;
    sim.turn = nxt();
    return -1;
  }
  sim.drawn = null;
  sim.turn = nxt();
  return -1;
}

/** Hard's look-ahead: each of the best few moves, played out over random deals of what it can't see */
function search(v, scored, budget, rng) {
  const top = scored.slice().sort((a, b) => b.score - a.score).slice(0, 4);
  if (top.length < 2) return top[0];
  const seen = new Set([...v.hand, ...v.discard]);
  const unseen = packs(1).filter((c) => !seen.has(c));
  const lacks = voids(v, 1);
  const per = Math.max(8, Math.floor(budget / top.length));
  let best = top[0], bestValue = -Infinity;
  for (const cand of top) {
    let value = 0;
    for (let k = 0; k < per; k++) {
      // Deal the unseen cards: opponents' hands (avoiding suits they seem to lack where possible), then the stock
      const pool = unseen.slice();
      for (let i = pool.length - 1; i > 0; i--) { const j = randomInt(rng, i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      const hands = v.counts.map((n, s) => {
        if (s === v.seat) return v.hand.slice();
        const h = [];
        for (let i = 0; i < pool.length && h.length < n; i++) {
          if (lacks[s].has(suitOf(pool[i])) && rankOf(pool[i]) !== EIGHT && pool.length - i > n - h.length) continue;
          h.push(pool.splice(i, 1)[0]);
          i--;
        }
        while (h.length < n && pool.length) h.push(pool.pop());
        return h;
      });
      const sim = { n: v.n, options: v.options, hands, stock: pool, discard: v.discard.slice(), suit: v.suit, turn: v.seat, dir: v.dir, pending: v.pending, drawn: v.drawn };
      const w = step(sim, cand.move, rng) >= 0 ? v.seat : playout(sim, v.seat, rng);
      if (w === v.seat) value += 1 + sim.hands.reduce((a, h, s) => a + (s === v.seat ? 0 : h.reduce((x, c) => x + cardPoints(c), 0)), 0) / 200;
      else if (w >= 0) value -= sim.hands[v.seat].reduce((x, c) => x + cardPoints(c), 0) / 100;
    }
    value = value / per + cand.score * 0.01;
    if (value > bestValue) { bestValue = value; best = cand; }
  }
  return best;
}

/** ctx: { level: { mistakes, memory, search }, persona, seed } → the move, with a one-line `reason` (for hints) */
export function decide(v, ctx = {}) {
  const level = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const rng = rngFrom(ctx.seed);
  const moves = legalFromView(v);
  if (!moves.length) return null;
  if (moves.length === 1) return { ...moves[0], reason: moves[0].type === 'draw' ? 'Nothing matches: draw a card.' : 'The only move.' };
  const scored = scoreMoves(v, moves, { persona: ctx.persona, memory: level.memory, rng });
  scored.sort((a, b) => b.score - a.score);
  let choice = scored[0];
  if (level.search > 0) choice = search(v, scored, level.search, rng) ?? choice;
  // Crazy Eights has few real decisions a hand, so a slip needs to come more often than in the bigger games to tell the levels apart
  else if (level.mistakes > 0 && scored.length > 1 && rng() / 4294967296 < Math.min(0.9, level.mistakes * 1.8)) {
    // A beginner's slip: any card that plays, picked without a plan (an 8 too, naming any suit), but never a draw with a card to play
    const plays = scored.filter((x) => x.move.type === 'play');
    if (plays.length) choice = plays[randomInt(rng, plays.length)];
  }
  return { ...choice.move, reason: choice.reason };
}
