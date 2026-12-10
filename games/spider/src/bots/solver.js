// The Spider solver: a best-first search with a node budget. It sees every card (it's the house checking a deal, not a player), so a win
// it finds is a real one. It checks the baked deals at build time (tools/bake-seeds.mjs) and gives hints in the game's worker. Budgets
// are counted in positions made, never milliseconds, so the same position always gets the same answer.
//
// How it keeps the search small:
// - Positions are packed into bytes, and one already made (with the columns in any order, and same-rank same-suit cards as one) is
//   skipped: in one suit there are eight of every card.
// - A move must get somewhere: turn a face-down card, empty a column, join a card to its own suit off another, or uncover a card that
//   isn't on its natural place. A run in one suit is split only when the part moved completes a run where it goes. Of several empty
//   columns only the first is tried, and a whole column never moves to an empty one.
// - The most promising position is searched next: runs off, then face-down cards turned, empty columns, cards on their own suit, and a
//   stock kept for later; fewer moves break ties.
// Pure: runs in Node, the worker and the page.

import { COLS, rankOf, suitIn, apply as applyRule } from '../rules/spider.js';

const HEAD = 2 + 2 * COLS;
/** The value's weights (tools/ may try others through SPIDER_W) */
const W = { run: 1000, stock: 2, depth: 0.6, empty: 45, down: 30, suited: 14, natural: 4, broken: 6, ...(globalThis.process?.env?.SPIDER_W ? JSON.parse(globalThis.process.env.SPIDER_W) : {}) };

class Search {
  constructor(state, { budget }) {
    this.suits = state.options.suits;
    this.R = new Int8Array(108);
    this.S = new Int8Array(108);
    for (let c = 0; c < 108; c++) {
      if (c === 52 || c === 53 || c === 106 || c === 107) continue;
      this.R[c] = rankOf(c);
      this.S[c] = suitIn(c, this.suits);
    }
    this.budget = budget;
    this.nodes = 0;
    this.seen = new Set();
    this.heap = [];
  }

  // --- positions as bytes: stock length, runs off, each column's length and face-down count, the columns' cards, the stock (top last) ---

  pack(cols, down, stock, found) {
    let n = HEAD + stock.length;
    for (const c of cols) n += c.length;
    const d = new Uint8Array(n);
    d[0] = stock.length;
    d[1] = found;
    let k = HEAD;
    for (let i = 0; i < COLS; i++) {
      d[2 + i] = cols[i].length;
      d[2 + COLS + i] = down[i];
      for (const c of cols[i]) d[k++] = c;
    }
    for (const c of stock) d[k++] = c;
    return d;
  }

  unpack(d) {
    const cols = [], down = [];
    let k = HEAD;
    for (let i = 0; i < COLS; i++) {
      const n = d[2 + i];
      cols.push(Array.from(d.subarray(k, k + n)));
      down.push(d[2 + COLS + i]);
      k += n;
    }
    return { cols, down, stock: Array.from(d.subarray(k, k + d[0])), found: d[1] };
  }

  /** The position's key: each column hashed by its cards' rank and suit (and how many are face down), summed so order doesn't matter */
  key(cols, down, stockLen) {
    let a = 0, b = 0;
    for (let i = 0; i < COLS; i++) {
      let h1 = 2166136261 ^ down[i], h2 = 5381 + down[i] * 31;
      for (const c of cols[i]) {
        const v = this.R[c] * 4 + this.S[c] + 1;
        h1 = Math.imul(h1 ^ v, 16777619);
        h2 = (Math.imul(h2, 33) + v) | 0;
      }
      h1 = Math.imul(h1 ^ cols[i].length, 16777619);
      a = (a + (h1 >>> 0)) >>> 0;
      b = (b + (h2 >>> 0)) >>> 0;
    }
    return `${a}:${b}:${stockLen}`;
  }

  // --- the rules, on packed positions ---

  runStart(c, down) {
    if (!c.length) return 0;
    let a = c.length - 1;
    const R = this.R, S = this.S;
    while (a > down && R[c[a - 1]] === R[c[a]] + 1 && S[c[a - 1]] === S[c[a]]) a--;
    return a;
  }

  /** How long a run in one suit, ending at the column's top, would be with `card`'s run (len long) put on it */
  completes(dest, ddown, card, len) {
    if (!dest.length) return false;
    const R = this.R, S = this.S;
    let n = len;
    let k = dest.length - 1;
    if (S[dest[k]] !== S[card] || R[dest[k]] !== R[card] + 1) return false;
    while (k >= ddown) {
      n++;
      if (k === ddown || R[dest[k - 1]] !== R[dest[k]] + 1 || S[dest[k - 1]] !== S[dest[k]]) break;
      k--;
    }
    return n >= 13 && R[dest[k]] === 13;
  }

  moves(p) {
    const { cols, down, stock } = p;
    const R = this.R, S = this.S;
    const out = [];
    let firstEmpty = -1;
    for (let i = 0; i < COLS; i++) if (!cols[i].length) { firstEmpty = i; break; }
    for (let i = 0; i < COLS; i++) {
      const c = cols[i];
      const n = c.length;
      if (!n) continue;
      const r = this.runStart(c, down[i]);
      for (let a = r; a < n; a++) {
        const card = c[a];
        for (let j = 0; j < COLS; j++) {
          if (j === i) continue;
          const dest = cols[j];
          if (!dest.length) {
            if (j !== firstEmpty || a === 0 || a > r) continue;
            // Into an empty column: a run off anything (parked there, so another can take its place)
            out.push([i, a, j]);
            continue;
          }
          const top = dest[dest.length - 1];
          if (R[top] !== R[card] + 1) continue;
          if (a > r) {
            // Splitting a run in one suit: only to complete a run where it goes
            if (this.completes(dest, down[j], card, n - a)) out.push([i, a, j]);
            continue;
          }
          if (a === 0 || a === down[i]) { out.push([i, a, j]); continue; }
          const under = c[a - 1];
          const natural = R[under] === R[card] + 1;
          if (S[top] === S[card] || !natural) out.push([i, a, j]);
        }
      }
    }
    if (stock.length && firstEmpty < 0) out.push(null);
    return out;
  }

  /** The position after a move (null: deal), as the rules have it: the turn on the column left, a finished run going off */
  play(p, m) {
    const cols = p.cols.map((c) => c.slice());
    const down = p.down.slice();
    const stock = p.stock.slice();
    let found = p.found;
    const turn = (i) => { if (cols[i].length && down[i] >= cols[i].length) down[i] = cols[i].length - 1; };
    const sweep = (i) => {
      const c = cols[i];
      const n = c.length;
      if (n - down[i] < 13 || this.R[c[n - 13]] !== 13) return;
      for (let k = n - 12; k < n; k++) if (this.R[c[k]] !== this.R[c[k - 1]] - 1 || this.S[c[k]] !== this.S[c[n - 13]]) return;
      c.length = n - 13;
      found++;
      turn(i);
    };
    if (m === null) {
      for (let i = 0; i < COLS; i++) cols[i].push(stock.pop());
      for (let i = 0; i < COLS; i++) sweep(i);
    } else {
      const [i, a, j] = m;
      cols[j].push(...cols[i].splice(a));
      turn(i);
      sweep(j);
    }
    return { cols, down, stock, found };
  }

  /** How promising a position is: higher first */
  value(p, depth) {
    const R = this.R, S = this.S;
    let v = p.found * W.run + p.stock.length * W.stock - depth * W.depth;
    for (let i = 0; i < COLS; i++) {
      const c = p.cols[i];
      if (!c.length) { v += W.empty; continue; }
      v -= p.down[i] * W.down;
      for (let k = p.down[i] + 1; k < c.length; k++) {
        if (R[c[k - 1]] === R[c[k]] + 1) v += S[c[k - 1]] === S[c[k]] ? W.suited : W.natural;
        else v -= W.broken;
      }
    }
    return v;
  }

  // --- the heap: the most promising node on top ---

  push(node) {
    const h = this.heap;
    h.push(node);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p].v >= node.v) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = node;
  }

  pop() {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (h.length) {
      let i = 0;
      const n = h.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        let mv = last.v;
        if (l < n && h[l].v > mv) { m = l; mv = h[l].v; }
        if (r < n && h[r].v > mv) m = r;
        if (m === i) break;
        h[i] = h[m];
        i = m;
      }
      h[i] = last;
    }
    return top;
  }

  run(state) {
    const start = { cols: state.tab.map((c) => c.slice()), down: state.down.slice(), stock: state.stock.slice(), found: state.found.length };
    if (start.found >= 8) return { won: true, path: [] };
    this.seen.add(this.key(start.cols, start.down, start.stock.length));
    this.push({ d: this.pack(start.cols, start.down, start.stock, start.found), parent: null, move: undefined, depth: 0, v: 0 });
    while (this.heap.length) {
      const node = this.pop();
      const p = this.unpack(node.d);
      for (const m of this.moves(p)) {
        if (this.nodes >= this.budget) return { won: false, exhausted: true };
        const q = this.play(p, m);
        const key = this.key(q.cols, q.down, q.stock.length);
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        this.nodes++;
        const child = { d: null, parent: node, move: m, depth: node.depth + 1, v: 0 };
        if (q.found >= 8) return { won: true, path: pathTo(child) };
        child.d = this.pack(q.cols, q.down, q.stock, q.found);
        child.v = this.value(q, child.depth);
        this.push(child);
      }
    }
    return { won: false, exhausted: false };
  }
}

function pathTo(node) {
  const out = [];
  for (let n = node; n.parent; n = n.parent) out.push(n.move);
  return out.reverse();
}

/**
 * Searches for a win from a rules state: { won, moves (rule moves, in order), nodes, exhausted (the budget ran out) }. `budget`: the most
 * positions it makes.
 */
export function solve(state, { budget = 200000 } = {}) {
  const search = new Search(state, { budget });
  const r = search.run(state);
  return { won: r.won, moves: r.won ? toRuleMoves(state, r.path) : [], nodes: search.nodes, exhausted: !!r.exhausted };
}

/** The solver's moves as rule moves, played forward through the rules so each carries its card (and is checked) */
export function toRuleMoves(state, path) {
  let s = state;
  const out = [];
  for (const m of path) {
    const rm = m === null ? { type: 'deal' } : { type: 'move', src: `t${m[0]}`, at: m[1], dst: `t${m[2]}`, card: s.tab[m[0]][m[1]] };
    const r = applyRule(s, rm);
    if (r.error) throw new Error(`solver move ${out.length + 1} refused: ${r.error}`);
    out.push(rm);
    s = r.state;
  }
  return out;
}
