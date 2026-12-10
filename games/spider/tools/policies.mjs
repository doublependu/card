// Play policies for the scripts, standing in for players of two strengths (Spider has no robots, so these play your seat): Novice plays
// the first move that looks useful, Solid looks a few moves ahead for the line that turns the most cards and builds the most in suit.
// Both see only what a player sees: the face-up cards, how many cards each column hides and how many the stock holds. Each deals when
// nothing on the table helps, and gives up (a new deal) when the stock is empty and nothing helps. The solver (src/bots/solver.js),
// which sees everything, is the third player.
//
// A policy is (seen, memory) → move | GIVE_UP, where `seen` is a rules-shaped position with the hidden cards unknown (seenOf, below,
// from a rules state; seenFromHook from what the test hook shows) and `memory` a {} the policy keeps for the game.
import { rankOf, suitIn, COLS } from '../src/rules/spider.js';

export const GIVE_UP = { type: 'giveup' };

/** A rules state as a player sees it: face-down cards unknown (null), the stock only its size */
export function seenOf(s) {
  return {
    suits: s.options.suits, tab: s.tab.map((col, i) => col.map((c, k) => (k < s.down[i] ? null : c))), down: s.down.slice(),
    stock: s.stock.length, found: s.found.length, won: s.won
  };
}

/** The same from the test hook's game view (visible()) */
export function seenFromHook(g) {
  return {
    suits: g.suits, tab: g.cols.map((col) => [...Array(col.down).fill(null), ...col.cards.map((x) => x.c)]), down: g.cols.map((col) => col.down),
    stock: g.stock.count, found: g.runs, won: g.won
  };
}

// --- the rules on a seen position (face-down cards unknown) ---

const R = (c) => rankOf(c);

function runStart(p, i) {
  const c = p.tab[i];
  if (!c.length) return 0;
  let a = c.length - 1;
  while (a > p.down[i] && R(c[a - 1]) === R(c[a]) + 1 && suitIn(c[a - 1], p.suits) === suitIn(c[a], p.suits)) a--;
  return a;
}

/** The moves a player can see: each card of a column's top run onto a card one higher or an empty column; the deal */
function moves(p) {
  const out = [];
  let empty = -1;
  for (let j = 0; j < COLS; j++) if (!p.tab[j].length) { empty = j; break; }
  for (let i = 0; i < COLS; i++) {
    const c = p.tab[i];
    if (!c.length || c[c.length - 1] === null) continue;
    for (let at = runStart(p, i); at < c.length; at++) {
      for (let j = 0; j < COLS; j++) {
        if (j === i) continue;
        const d = p.tab[j];
        if (!d.length) { if (j === empty && at > 0) out.push({ type: 'move', src: `t${i}`, at, dst: `t${j}` }); continue; }
        const top = d[d.length - 1];
        if (top !== null && R(top) === R(c[at]) + 1) out.push({ type: 'move', src: `t${i}`, at, dst: `t${j}` });
      }
    }
  }
  return out;
}

/** A seen position after a move: an uncovered card stays unknown (null) and is marked turned */
function play(p, m) {
  const tab = p.tab.map((c) => c.slice());
  const down = p.down.slice();
  const i = Number(m.src.slice(1)), j = Number(m.dst.slice(1));
  tab[j].push(...tab[i].splice(m.at));
  let turned = 0;
  if (tab[i].length && down[i] >= tab[i].length) { down[i] = tab[i].length - 1; turned = 1; }
  let found = p.found;
  // A run of 13 in one suit at the top of j goes off
  const d = tab[j];
  if (d.length - down[j] >= 13 && d[d.length - 13] !== null && R(d[d.length - 13]) === 13) {
    let ok = true;
    for (let k = d.length - 12; k < d.length; k++) if (R(d[k]) !== R(d[k - 1]) - 1 || suitIn(d[k], p.suits) !== suitIn(d[k - 1], p.suits)) { ok = false; break; }
    if (ok) { d.length -= 13; found++; if (d.length && down[j] >= d.length) { down[j] = d.length - 1; turned++; } }
  }
  return { ...p, tab, down, found, turned: (p.turned ?? 0) + turned };
}

/** How good a seen position looks: runs off, cards turned, empty columns, cards on their own suit; mixed links and unknowns cost */
function value(p) {
  let v = p.found * 1000 + (p.turned ?? 0) * 60;
  for (let i = 0; i < COLS; i++) {
    const c = p.tab[i];
    if (!c.length) { v += 50; continue; }
    v -= p.down[i] * 30;
    // A turned card (null on top of the face-up part) is unknown: worth the turn, counted above
    for (let k = p.down[i] + 1; k < c.length; k++) {
      if (c[k] === null || c[k - 1] === null) continue;
      if (R(c[k - 1]) === R(c[k]) + 1) v += suitIn(c[k - 1], p.suits) === suitIn(c[k], p.suits) ? 14 : 4;
      else v -= 6;
    }
    // A king at the bottom of a column (nothing under it) is in its best place
    if (p.down[i] === 0 && c[0] !== null && R(c[0]) === 13) v += 8;
  }
  return v;
}

/** A position's key by what the cards are, not which instance: one suit has eight of every card */
const keyOf = (p) => p.tab.map((c, i) => `${p.down[i]}:${c.map((x) => (x === null ? '?' : R(x) * 4 + suitIn(x, p.suits))).join('.')}`).sort().join('|');

/** Has the player been in this position before? (policies don't go round in circles) */
function fresh(mem, p) {
  mem.seen ??= new Set();
  return !mem.seen.has(keyOf(p));
}

function remember(mem, p) {
  mem.seen ??= new Set();
  mem.seen.add(keyOf(p));
}

/** The move to make room for a deal: any card into the empty column (the one that leaves the best position), or null */
function fill(p, list) {
  let best = null, bv = -Infinity;
  for (const m of list) {
    if (p.tab[Number(m.dst.slice(1))].length) continue;
    const v = value(play(p, m));
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

/** Deal, or make room to deal, or give up */
function dealOrQuit(p, list, mem) {
  if (p.stock && p.tab.every((c) => c.length)) { mem.seen = new Set(); mem.peak = -Infinity; mem.idle = 0; return { type: 'deal' }; }
  if (p.stock) { const m = fill(p, list); if (m) return m; }
  return GIVE_UP;
}

/** The moves worth searching (the solver's pruning): the whole top run into the first empty column; a run in one suit split only to finish a run */
function searchMoves(p) {
  const out = [];
  let empty = -1;
  for (let j = 0; j < COLS; j++) if (!p.tab[j].length) { empty = j; break; }
  for (let i = 0; i < COLS; i++) {
    const c = p.tab[i];
    if (!c.length || c[c.length - 1] === null) continue;
    const r = runStart(p, i);
    for (let at = r; at < c.length; at++) {
      const card = c[at];
      const under = at > p.down[i] ? c[at - 1] : null;
      const natural = under !== null && R(under) === R(card) + 1;
      for (let j = 0; j < COLS; j++) {
        if (j === i) continue;
        const d = p.tab[j];
        if (!d.length) { if (j === empty && at === r && at > 0) out.push({ type: 'move', src: `t${i}`, at, dst: `t${j}` }); continue; }
        const top = d[d.length - 1];
        if (top === null || R(top) !== R(card) + 1) continue;
        if (at > r) {
          // Splitting a run in one suit: only when the part moved finishes a run where it goes
          if (completes(p, j, card, c.length - at)) out.push({ type: 'move', src: `t${i}`, at, dst: `t${j}` });
          continue;
        }
        if (at === 0 || at === p.down[i] || !natural || suitIn(top, p.suits) === suitIn(card, p.suits)) out.push({ type: 'move', src: `t${i}`, at, dst: `t${j}` });
      }
    }
  }
  return out;
}

/** Would `len` cards from `card` down, put on column j, finish a run from a king? */
function completes(p, j, card, len) {
  const d = p.tab[j];
  let k = d.length - 1;
  if (suitIn(d[k], p.suits) !== suitIn(card, p.suits)) return false;
  let n = len + 1;
  while (k > p.down[j] && d[k - 1] !== null && R(d[k - 1]) === R(d[k]) + 1 && suitIn(d[k - 1], p.suits) === suitIn(d[k], p.suits)) { k--; n++; }
  return n >= 13 && R(d[k]) === 13;
}

/**
 * A best-first search over the moves it can see (never a deal) for the best position within `budget` positions, stopping a line where a
 * card turns (what it is isn't known yet). Returns the first move of the line to it, or null when nothing beats the best position since
 * the last deal (a line that only climbs back to where it was isn't progress).
 */
function lookahead(p, mem, budget = 3000) {
  const base = Math.max(value(p), mem.peak ?? -Infinity);
  let best = null, bv = base + 0.5;
  const seen = new Set([keyOf(p)]);
  const heap = [{ q: { ...p, turned: 0 }, v: 0, first: null, depth: 0 }];
  let nodes = 0;
  while (heap.length && nodes < budget) {
    // The most promising node (a small list: a linear scan is fine)
    let bi = 0;
    for (let k = 1; k < heap.length; k++) if (heap[k].v > heap[bi].v) bi = k;
    const node = heap[bi];
    heap[bi] = heap[heap.length - 1];
    heap.pop();
    for (const m of searchMoves(node.q)) {
      const r = play(node.q, m);
      const k = keyOf(r);
      if (seen.has(k) || mem.seen?.has(k)) continue;
      seen.add(k);
      nodes++;
      const v = value(r) - (node.depth + 1) * 0.5;
      const first = node.first ?? m;
      if (v > bv) { bv = v; best = first; }
      if (r.turned === node.q.turned && r.found === node.q.found && node.depth < 8) heap.push({ q: r, v, first, depth: node.depth + 1 });
    }
  }
  return best;
}

/** Moves without a new best position before a policy deals anyway */
const IDLE = 30;

export const POLICIES = {
  /** The first move that looks useful: a run finished, a card onto its own suit, a card turned, a column emptied; else deal */
  novice(p, mem) {
    if (p.won) return GIVE_UP;
    const list = moves(p);
    const score = (m) => {
      const i = Number(m.src.slice(1)), j = Number(m.dst.slice(1));
      const c = p.tab[i], d = p.tab[j];
      const r = play(p, m);
      if (r.found > p.found) return 100;
      if (!fresh(mem, r)) return -1;
      const suited = d.length && suitIn(d[d.length - 1], p.suits) === suitIn(c[m.at], p.suits);
      const under = m.at > 0 ? c[m.at - 1] : null;
      const natural = under !== null && R(under) === R(c[m.at]) + 1;
      const underSuited = natural && suitIn(under, p.suits) === suitIn(c[m.at], p.suits);
      if (r.turned) return 50;
      if (!d.length) return -1;
      if (m.at === 0) return 40;
      if (suited && !underSuited) return 30;
      if (!natural) return 10;
      return -1;
    };
    mem.idle = (mem.idle ?? 0) + 1;
    let best = null, bs = 0;
    if (mem.idle <= IDLE * 2) for (const m of list) { const s = score(m); if (s > bs) { bs = s; best = m; } }
    if (best) { remember(mem, play(p, best)); return best; }
    return dealOrQuit(p, list, mem);
  },

  /**
   * Searches the moves it can see for a line better than the best position since the last deal (a line that only climbs back to where it was
   * isn't progress); deals when there's none, or after IDLE moves without a new best
   */
  solid(p, mem) {
    if (p.won) return GIVE_UP;
    const v = value(p);
    if (v > (mem.peak ?? -Infinity)) { mem.peak = v; mem.idle = 0; }
    mem.idle = (mem.idle ?? 0) + 1;
    const m = mem.idle > IDLE ? null : lookahead(p, mem);
    if (m) { remember(mem, play(p, m)); return m; }
    return dealOrQuit(p, moves(p), mem);
  }
};
