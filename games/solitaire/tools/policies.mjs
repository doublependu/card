// Play policies for the scripts, standing in for players of three strengths (Solitaire has no robots, so these play your seat): Novice
// plays the first useful move it sees, Solid looks a few moves ahead for the line that turns the most cards, and the solver
// (src/bots/solver.js) plays a found win. Novice
// and Solid see only what a player sees: the face-up cards, the waste's top card and how many cards the stock holds. Each gives up
// (a new deal) once a full turn through the stock brings nothing new.
//
// A policy is (seen, memory) → move | GIVE_UP, where `seen` is a rules-shaped position with the hidden cards unknown (seenOf, below,
// from a rules state; seenFromHook from what the test hook shows) and `memory` a {} the policy keeps for the game.
import { legal, kRank, isRed, foundationFor, cardOf } from '../src/rules/klondike.js';

export const GIVE_UP = { type: 'giveup' };
const idx = (code) => Number(code.slice(1));

/** A rules state as a player sees it: face-down cards and the stock unknown (null) */
export function seenOf(s) {
  return {
    options: s.options, tab: s.tab.map((col, i) => col.map((c, k) => (k < s.down[i] ? null : c))), down: s.down.slice(),
    stock: s.stock.map(() => null), waste: s.waste.slice(), found: s.found.map((f) => f.slice()), pass: s.pass, won: s.won
  };
}

/** The same from the test hook's game view (visible()) */
export function seenFromHook(g) {
  const found = g.found.map((f) => {
    if (!f.count) return [];
    const suit = f.top & 3;
    return Array.from({ length: f.count }, (_, k) => cardOf(k + 1, suit));
  });
  return {
    options: { draw: g.draw, passes: g.passes }, tab: g.cols.map((col) => [...Array(col.down).fill(null), ...col.cards.map((x) => x.c)]),
    down: g.cols.map((col) => col.down), stock: Array(g.stock.count).fill(null),
    waste: [...Array(Math.max(0, (g.wasteCount ?? g.waste.length) - g.waste.length)).fill(null), ...g.waste.map((x) => x.c)], found, pass: g.pass, won: g.won
  };
}

/**
 * Counts moves since the last progress, a new best for face-down cards left, cards up or cards left in the stock and waste (so draws,
 * shuffles and a card going up and down again aren't progress); true once a whole turn through the stock (and a few more) brought nothing.
 */
function idle(p, mem) {
  const down = p.down.reduce((a, b) => a + b, 0), up = p.found.reduce((a, f) => a + f.length, 0), talon = p.stock.length + p.waste.length;
  const b = mem.best;
  if (!b || down < b.down || up > b.up || talon < b.talon) {
    mem.best = { down: Math.min(down, b?.down ?? down), up: Math.max(up, b?.up ?? up), talon: Math.min(talon, b?.talon ?? talon) };
    mem.idle = 0;
  }
  mem.idle = (mem.idle ?? 0) + 1;
  const cycle = Math.ceil((p.stock.length + p.waste.length) / p.options.draw) + 2;
  return mem.idle > cycle + 8;
}

/** Draws, or turns the waste over, or gives up */
function talon(p, moves) {
  return moves.find((m) => m.type === 'draw') ?? moves.find((m) => m.type === 'recycle') ?? GIVE_UP;
}

const safeUp = (p, c) => {
  const k = kRank(c);
  if (k <= 2) return true;
  const other = isRed(c) ? [0, 3] : [1, 2];
  const height = (suit) => p.found.find((f) => f.length && (f[0] & 3) === suit)?.length ?? 0;
  return other.every((suit) => height(suit) >= k - 1);
};

/**
 * Solid's look ahead, on what it knows: the face-up cards, the foundations, and (in draw 1 with unlimited passes, where any card in the
 * stock can be drawn up again) every stock card it has seen go by. Tries lines of up to `depth` moves and scores where they end:
 * face-down cards turned most, then cards up, then stock cards placed. A turned card is unknown, so its column is closed to the search.
 * Returns the best line that improves on standing still, as steps { card, from, at, to }, or null.
 */
function lookahead(p, known, depth = 4) {
  const cols = p.tab.map((col, i) => col.slice(p.down[i]));
  const down = p.down.slice();
  const height = [0, 0, 0, 0];
  for (const f of p.found) if (f.length) height[f[0] & 3] = f.length;
  const talon = known.slice();
  const closed = Array(7).fill(false);
  let reveals = 0, placed = 0, ups = 0, downs = 0;
  const fitsF = (c) => height[c & 3] === kRank(c) - 1;
  const fitsC = (c, j) => {
    if (closed[j]) return false;
    const col = cols[j];
    if (!col.length) return down[j] === 0 && kRank(c) === 13;
    const t = col[col.length - 1];
    return kRank(t) === kRank(c) + 1 && isRed(t) !== isRed(c);
  };
  // Weights tuned on the baked winnable deals (npm run balance): an empty column counts, a card up a little less than you'd think
  const score = () => reveals * 12 + ups * 2 + placed * 2 - downs * 3 + 3 * cols.filter((c, j) => !c.length && !down[j] && !closed[j]).length;
  const seen = new Set();
  const path = [];
  let best = null, bestScore = score();
  const keyOf = () => `${cols.map((c) => c.join('.')).join('|')}/${height.join(',')}/${talon.length}/${closed.join('')}`;
  const leave = (i) => {
    // A column's last face-up card left: the next face-down card turns, unknown to the search
    if (!cols[i].length && down[i] > 0) { closed[i] = true; reveals++; return true; }
    return false;
  };
  function dfs(d, step) {
    if (step) path.push(step);
    try { walk(d); } finally { if (step) path.pop(); }
  }
  function walk(d) {
    const k = keyOf();
    if (seen.has(k)) return;
    seen.add(k);
    const sc = score() - (depth - d) * 0.05;
    if (path.length && sc > bestScore + 1e-9) { bestScore = sc; best = path.slice(); }
    if (d === 0) return;
    // Column tops and stock cards up
    for (let i = 0; i < 7; i++) {
      const col = cols[i];
      if (closed[i] || !col.length) continue;
      const c = col[col.length - 1];
      if (!fitsF(c)) continue;
      col.pop(); height[c & 3]++; ups++;
      const r = leave(i);
      dfs(d - 1, { card: c, from: `t${i}`, to: 'f' });
      if (r) { closed[i] = false; reveals--; }
      col.push(c); height[c & 3]--; ups--;
    }
    for (let t = 0; t < talon.length; t++) {
      const c = talon[t];
      if (fitsF(c)) {
        talon.splice(t, 1); height[c & 3]++; ups++; placed++;
        dfs(d - 1, { card: c, from: 'w', to: 'f' });
        talon.splice(t, 0, c); height[c & 3]--; ups--; placed--;
      }
      for (let j = 0; j < 7; j++) {
        if (!fitsC(c, j)) continue;
        if (!cols[j].length && cols.findIndex((x, y) => !x.length && !down[y] && !closed[y]) !== j) continue;
        talon.splice(t, 1); cols[j].push(c); placed++;
        dfs(d - 1, { card: c, from: 'w', to: `t${j}` });
        talon.splice(t, 0, c); cols[j].pop(); placed--;
      }
    }
    // Runs between columns: a whole run off face-down cards, or part of one
    for (let i = 0; i < 7; i++) {
      const col = cols[i];
      if (closed[i] || !col.length) continue;
      for (let at = 0; at < col.length; at++) {
        const c = col[at];
        if (at === 0 && down[i] === 0 && kRank(c) === 13) continue; // a king from one empty place to another gains nothing
        for (let j = 0; j < 7; j++) {
          if (j === i || !fitsC(c, j)) continue;
          if (!cols[j].length && cols.findIndex((x, y) => !x.length && !down[y] && !closed[y]) !== j) continue;
          const run = col.splice(at);
          cols[j].push(...run);
          const r = leave(i);
          dfs(d - 1, { card: c, from: `t${i}`, at: at + down[i], to: `t${j}` });
          if (r) { closed[i] = false; reveals--; }
          cols[j].splice(cols[j].length - run.length);
          col.push(...run);
        }
      }
    }
    // A card back down from a foundation, to build on
    for (let s = 0; s < 4; s++) {
      if (!height[s]) continue;
      const c = cardOf(height[s], s);
      for (let j = 0; j < 7; j++) {
        if (!cols[j].length || !fitsC(c, j)) continue;
        height[s]--; cols[j].push(c); downs++;
        dfs(d - 1, { card: c, from: `f${s}`, to: `t${j}` });
        height[s]++; cols[j].pop(); downs--;
      }
    }
  }
  dfs(depth, null);
  return best;
}

/** The legal move (or the draws) that starts a look-ahead line */
function moveFor(p, moves, step) {
  if (step.from === 'w') {
    const top = p.waste[p.waste.length - 1];
    if (top !== step.card) return null;
    return moves.find((m) => m.type === 'move' && m.src === 'w' && (step.to === 'f' ? m.dst[0] === 'f' : m.dst === step.to)) ?? null;
  }
  if (step.from[0] === 'f') return moves.find((m) => m.type === 'move' && m.src[0] === 'f' && m.card === step.card && m.dst === step.to) ?? null;
  return moves.find((m) => m.type === 'move' && m.src === step.from && (step.to === 'f' ? m.dst[0] === 'f' : m.dst === step.to && m.at === step.at)) ?? null;
}

export const POLICIES = {
  /** The first useful move it sees: anything up to the foundations, then a move that turns a card, then the waste onto a column */
  novice(p, mem) {
    if (idle(p, mem)) return GIVE_UP;
    const moves = legal(p);
    const pick = (pred) => moves.find((m) => m.type === 'move' && pred(m));
    return pick((m) => m.dst[0] === 'f' && m.src[0] !== 'f')
      ?? pick((m) => m.src[0] === 't' && m.dst[0] === 't' && m.at === p.down[idx(m.src)] && p.down[idx(m.src)] > 0)
      ?? pick((m) => m.src === 'w' && m.dst[0] === 't' && p.tab[idx(m.dst)].length > 0)
      ?? talon(p, moves);
  },

  /**
   * A sensible player: looks up to four moves ahead (lookahead) for the line that turns the most face-down cards, and plays it out. When
   * no line helps: cards up when nothing will need them; turn face-down cards, the longest column first; kings into empty columns; the
   * waste onto the columns; and only when a turn through the stock finds nothing, cards up that might still be needed.
   */
  solid(p, mem) {
    if (idle(p, mem)) return GIVE_UP;
    const moves = legal(p);
    // What it has seen of the stock: in draw 1 with unlimited passes, any of it can be drawn up again
    mem.talon ??= new Set();
    const top = p.waste[p.waste.length - 1];
    if (top !== undefined) mem.talon.add(top);
    const onTable = new Set([...p.tab.flat(), ...p.found.flat()]);
    for (const c of mem.talon) if (onTable.has(c)) mem.talon.delete(c);
    const everyCard = p.options.draw === 1 && !p.options.passes;
    const known = everyCard ? [...mem.talon] : top !== undefined ? [top] : [];
    // It follows a line it found until the line is played out or stops fitting, then looks again
    for (let tries = 0; tries < 2; tries++) {
      if (!mem.plan?.length) mem.plan = lookahead(p, known, 4) ?? [];
      const step = mem.plan[0];
      if (!step) break;
      const m = moveFor(p, moves, step);
      if (m) { mem.plan.shift(); return m; }
      // The card it wants is in the stock: draw towards it
      if (step.from === 'w' && known.includes(step.card)) return talon(p, moves);
      mem.plan = null;
    }
    let best = null, bestScore = -Infinity;
    const offer = (m, score) => { if (score > bestScore) { best = m; bestScore = score; } };
    const lastResort = (mem.idle ?? 0) > Math.ceil((p.stock.length + p.waste.length) / p.options.draw) + 1;
    for (const m of moves) {
      if (m.type !== 'move') continue;
      const src = m.src[0], i = src === 'w' ? -1 : idx(m.src);
      if (src === 'f') continue;
      if (m.dst[0] === 'f') {
        const reveals = src === 't' && p.down[i] > 0 && p.down[i] === p.tab[i].length - 1;
        if (safeUp(p, m.card)) offer(m, 100 + (reveals ? 10 : 0));
        else if (reveals) offer(m, 70 + p.down[i]);
        else if (src === 'w') offer(m, 30);
        else if (lastResort) offer(m, 12);
        continue;
      }
      const j = idx(m.dst);
      const empty = !p.tab[j].length;
      // Only the first empty column: the others are the same move
      if (empty && p.tab.findIndex((col) => !col.length) !== j) continue;
      if (src === 't') {
        if (m.at === p.down[i] && p.down[i] > 0) { offer(m, 80 + p.down[i] * 2 + (empty ? -1 : 0)); continue; }
        if (m.at === 0) continue; // a whole column to another column (or a king from one empty place to another) gains nothing
        // Part of a run, to free the card under it for the foundations
        if (m.at > p.down[i] && foundationFor(p, p.tab[i][m.at - 1]) >= 0 && safeUp(p, p.tab[i][m.at - 1])) offer(m, 55);
        continue;
      }
      // From the waste: a king to an empty column only if no king in a column is waiting to come off face-down cards
      if (empty) {
        const kingWaits = p.tab.some((col, x) => p.down[x] > 0 && col[p.down[x]] !== null && kRank(col[p.down[x]]) === 13);
        if (!kingWaits) offer(m, 50);
        continue;
      }
      offer(m, 45);
    }
    if (best && bestScore >= 0) return best;
    return talon(p, moves);
  }
};
