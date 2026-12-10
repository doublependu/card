// The Go Fish robots. They decide from the view only (their own hand, everyone's counts and books, and the asks so far). Pure: runs in
// the worker, the page and Node.
//
// What everyone at the table can work out from the asks (knowledge()): a player who asks for 7s holds a 7; a player handed 7s holds them
// all; a player who says "Go fish" to 7s holds none (until they draw); a book of 7s means nobody holds one. Easy forgets most of the
// asks; Normal remembers the recent ones; Hard remembers them all, counts the cards still unaccounted for, and weighs what an ask gives
// away about its own hand (asking for 7s tells everyone you hold one). Personalities tilt it: careful robots stick to what they know,
// bold ones go for big guesses, tricky ones ask from their pairs first so their threes stay quiet.

import { rankOf, RANK_PLURALS } from '@card/shared/cards/ids.js';
import { rngFrom } from '@card/shared/bots/tools.js';
import { randomInt } from '@card/shared/rules/deck.js';
import { ranksIn, countRank } from '../rules/fish.js';

/** The legal moves from a view (the same as the rules' legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  const ts = v.counts.map((c, s) => s).filter((s) => s !== v.seat && v.counts[s] > 0);
  if (!v.hand.length || !ts.length) return v.stockCount ? [{ type: 'draw', seat: v.seat }] : [];
  const moves = [];
  for (const rank of ranksIn(v.hand)) for (const target of ts) moves.push({ type: 'ask', seat: v.seat, target, rank });
  return moves;
}

/**
 * What the asks say about each player's hand: has[p][r] (at least this many), none[p][r] (none at all). `keep(i)` says whether entry i of
 * the log is remembered (a forgetful robot drops some); the books on the table are always known.
 */
export function knowledge(v, keep = () => true) {
  const has = Array.from({ length: v.n }, () => Array(13).fill(0));
  const none = Array.from({ length: v.n }, () => Array(13).fill(false));
  const drew = (p) => { for (let r = 0; r < 13; r++) none[p][r] = false; };
  v.log.forEach((e, i) => {
    if (e.type === 'draw') { drew(e.seat); return; }
    if (e.type !== 'ask') return;
    const remember = keep(i);
    const { seat: p, target: q, rank: r } = e;
    if (e.got) {
      if (remember) { has[p][r] = Math.max(1, has[p][r]) + e.got; has[q][r] = 0; none[q][r] = true; }
      else { has[q][r] = 0; }
    } else {
      if (remember) { has[p][r] = Math.max(1, has[p][r]); none[q][r] = true; }
      if (e.fished) { drew(p); if (e.lucky && remember) has[p][r] += 1; }
    }
  });
  // Books: nobody holds the rank; a player's count caps what they can hold
  for (const b of v.books) for (const r of b) for (let p = 0; p < v.n; p++) { has[p][r] = 0; none[p][r] = true; }
  for (let p = 0; p < v.n; p++) {
    let total = has[p].reduce((a, x) => a + x, 0);
    // Knowledge that adds up to more cards than they hold is stale (cards went into a book we didn't see coming): trust the newest
    while (total > v.counts[p]) {
      const r = has[p].findIndex((x) => x > 0);
      has[p][r] -= 1;
      total--;
    }
    if (!v.counts[p]) for (let r = 0; r < 13; r++) { has[p][r] = 0; none[p][r] = true; }
  }
  return { has, none };
}

/** The chance that player p holds at least one card of rank r, given the knowledge and what the seat holds */
export function chance(v, k, p, r) {
  if (k.has[p][r] > 0) return 1;
  if (k.none[p][r]) return 0;
  const mine = countRank(v.hand, r);
  const booked = v.books.some((b) => b.includes(r));
  if (booked) return 0;
  // The cards of r nobody is known to hold, and the hidden places they could be: others' unknown cards and the stock
  let placed = mine;
  for (let q = 0; q < v.n; q++) if (q !== v.seat) placed += k.has[q][r];
  const free = 4 - placed;
  if (free <= 0) return 0;
  let pool = v.stockCount;
  const slots = [];
  for (let q = 0; q < v.n; q++) {
    if (q === v.seat) continue;
    const known = k.has[q].reduce((a, x) => a + x, 0);
    const open = Math.max(0, v.counts[q] - known);
    slots[q] = k.none[q][r] ? 0 : open;
    pool += open;
  }
  const f = slots[p] ?? 0;
  if (!f || !pool) return 0;
  // 1 - (no card of r among p's f open places): hypergeometric
  let miss = 1;
  for (let i = 0; i < f; i++) miss *= Math.max(0, pool - free - i) / (pool - i);
  return 1 - miss;
}

/** Has the seat already told the table it holds rank r (an earlier ask for it, or cards of it handed over)? */
const shown = (v, r) => v.log.some((e) => e.type === 'ask' && e.seat === v.seat && e.rank === r);

/** Heuristic scores for each ask; higher is better: [{ move, score, reason, p }] */
export function scoreMoves(v, moves, { persona = {}, memory = 1, recent = Infinity, rng = null, hard = false } = {}) {
  const careful = persona.careful ?? 0.6, bold = persona.bold ?? 0.5, tricky = persona.tricky ?? 0.2;
  const forget = (i) => {
    if (v.log.length - i <= recent && memory >= 1) return true;
    if (v.log.length - i > recent) return false;
    return !rng || rng() / 4294967296 < memory;
  };
  const k = knowledge(v, forget);
  const name = (p) => v.names?.[p] ?? `player ${p + 1}`;
  return moves.map((m) => {
    if (m.type === 'draw') return { move: m, score: 0, p: 0, reason: 'You have no cards to ask with: draw one from the stock.' };
    const { target: p, rank: r } = m;
    const pr = chance(v, k, p, r);
    const mine = countRank(v.hand, r);
    let score = pr * (10 + mine * 3 + (mine === 3 ? 6 : 0));
    // A guess goes better at a player with many cards
    if (pr < 1) score += (v.counts[p] / 13) * (1 + bold);
    if (pr === 1) score += 4 * careful;
    if (hard) {
      // What the ask gives away: the table learns you hold r. Free if they know already; dear with a pair or a three nobody knows of
      if (!shown(v, r) && pr < 1) score -= (mine >= 2 ? 2.2 : 1.2) * (1 - pr) * (1 + tricky);
      // Fishing for a rank whose cards are mostly unaccounted for may still come up lucky from the stock
      score += (1 - pr) * 0.6 * mine;
    }
    let reason;
    const plural = RANK_PLURALS[r];
    if (pr === 1) {
      const e = [...v.log].reverse().find((x) => x.type === 'ask' && x.rank === r && (x.seat === p || (x.got && x.seat === p)));
      reason = e ? `Ask ${name(p)} for ${plural}: ${name(p)} asked for ${plural}, so ${name(p)} is holding some.` : `Ask ${name(p)} for ${plural}: you know ${name(p)} has some.`;
    } else if (pr === 0) reason = `${name(p)} has no ${plural}, as far as anyone knows: ask for something else.`;
    else reason = `Ask ${name(p)} for ${plural}: ${mine >= 3 ? 'one more makes a book, and ' : mine === 2 ? 'you have two, and ' : ''}${name(p)} has ${v.counts[p]} cards, so there’s a ${Math.round(pr * 100)}% chance.`;
    return { move: m, score, p: pr, reason };
  });
}

/** ctx: { level: { mistakes, memory, search }, persona, seed, names } → the move, with a one-line `reason` (for hints) */
export function decide(v, ctx = {}) {
  const level = ctx.level ?? { mistakes: 0, memory: 1, search: 0 };
  const rng = rngFrom(ctx.seed);
  const moves = legalFromView(v);
  if (!moves.length) return null;
  if (moves.length === 1) {
    const only = scoreMoves({ ...v, names: ctx.names ?? v.names }, moves)[0];
    return { ...moves[0], reason: only.reason };
  }
  // Easy forgets most of the asks and slips often; Normal remembers the last dozen; Hard remembers everything and weighs what it gives away
  // Easy remembers only the last two asks and mostly asks at random (a beginner wins about one game in five against it); Normal
  // remembers the last twenty; Hard remembers them all. Measured with tools/balance.mjs.
  const hard = level.search > 0;
  const easy = level.memory < 0.5;
  const E = globalThis.process?.env ?? {};
  const recent = hard ? Infinity : easy ? Number(E.EASY_RECENT ?? 2) : Number(E.NORMAL_RECENT ?? 20);
  const memory = hard || easy ? 1 : level.memory;
  const slip = easy ? Number(E.EASY_SLIP ?? 0.9) : Number(E.NORMAL_SLIP ?? 0.1);
  const scored = scoreMoves({ ...v, names: ctx.names ?? v.names }, moves, { persona: ctx.persona, memory, recent, rng, hard });
  scored.sort((a, b) => b.score - a.score || a.move.target - b.move.target || a.move.rank - b.move.rank);
  let choice = scored[0];
  if (level.mistakes > 0 && rng() / 4294967296 < Math.min(0.9, slip)) {
    // A beginner's ask: a rank from the hand and a player, picked without a plan
    choice = scored[randomInt(rng, scored.length)];
  }
  return { ...choice.move, reason: choice.reason };
}

export { rankOf };
