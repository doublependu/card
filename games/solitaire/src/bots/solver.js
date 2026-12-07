// The Klondike solver: a depth-first search with move pruning and a transposition table. It sees every card (it's the house checking a
// deal, not a player), so a win it finds is a real one. It checks the baked deals at build time (tools/bake-seeds.mjs) and gives hints
// in the game's worker. Budgets are counted in positions searched, never milliseconds, so the same position always gets the same answer.
//
// How it keeps the search small:
// - The stock and waste are one row of cards (the talon) with a mark where the waste ends. A move from the talon is a "macro": draw (and
//   turn the waste over) until that card is on top, then play it. So drawing is never a move of its own, and only cards the draws can
//   actually reach (every third in draw 3) are tried.
// - Cards that can go to a foundation safely (both foundations of the other colour are at least one rank below) go at once.
// - A run moves between columns only if it turns a card, empties a column for a king, or uncovers a card that can go up at once. A
//   king that is already at the bottom of a column never moves to another empty one; of several empty columns only the first is tried.
// - A foundation card comes back down only if something could then go on it.
// - Positions already searched (columns in any order) are skipped.
// Pure: runs in Node, the worker and the page.

import { recyclesLeft, apply as applyRule, foundationFor } from '../rules/klondike.js';

const KR = new Int8Array(52), SU = new Int8Array(52), RED = new Uint8Array(52);
for (let c = 0; c < 52; c++) {
  const r = c >> 2;
  KR[c] = r === 12 ? 1 : r + 2;
  SU[c] = c & 3;
  RED[c] = SU[c] === 1 || SU[c] === 2 ? 1 : 0;
}
const CARD = (k, s) => (k === 1 ? 12 : k - 2) * 4 + s;

class Search {
  constructor(state, { budget, passLimit }) {
    this.cols = state.tab.map((c) => c.slice());
    this.down = state.down.slice();
    this.found = [0, 0, 0, 0];
    for (const f of state.found) if (f.length) this.found[SU[f[0]]] = f.length;
    this.foundTotal = this.found[0] + this.found[1] + this.found[2] + this.found[3];
    this.T = state.waste.concat(state.stock.slice().reverse());
    this.w = state.waste.length;
    this.D = state.options.draw;
    const left = recyclesLeft(state);
    this.rec = passLimit !== undefined && passLimit !== null ? Math.min(left, Math.max(0, passLimit - state.pass)) : left;
    this.limited = this.rec !== Infinity;
    this.budget = budget;
    this.nodes = 0;
    this.out = false;
    this.seen = new Set();
    this.path = [];
  }

  fitsFound(c) { return this.found[SU[c]] === KR[c] - 1; }

  fitsCol(c, j) {
    const col = this.cols[j];
    if (!col.length) return KR[c] === 13;
    const top = col[col.length - 1];
    return KR[top] === KR[c] + 1 && RED[top] !== RED[c];
  }

  safe(c) {
    const k = KR[c];
    if (k <= 2) return true;
    const red = RED[c];
    // The two suits of the other colour
    const a = red ? 0 : 1, b = red ? 3 : 2;
    return this.found[a] >= k - 1 && this.found[b] >= k - 1;
  }

  key() {
    const parts = new Array(7);
    for (let i = 0; i < 7; i++) {
      const col = this.cols[i], d = this.down[i];
      let s = '';
      for (let k = 0; k < col.length; k++) s += String.fromCharCode(col[k] + (k < d ? 160 : 48));
      parts[i] = s;
    }
    parts.sort();
    let t = '';
    for (let k = 0; k < this.T.length; k++) t += String.fromCharCode(this.T[k] + 48);
    const mark = this.D === 1 && !this.limited ? '' : this.limited ? `${this.w}.${this.rec}` : `${this.w}`;
    return `${parts.join('|')}#${this.found[0]}${this.found[1]}${this.found[2]}${this.found[3]}#${t}#${mark}`;
  }

  // --- moves: { k: kind, …, pri }; kinds 0 column→foundation, 1 talon→foundation, 2 talon→column, 3 column→column, 4 foundation→column

  flipAfter(i) {
    const col = this.cols[i];
    if (col.length && this.down[i] >= col.length) { this.down[i] = col.length - 1; return true; }
    return false;
  }

  doMove(m) {
    switch (m.k) {
      case 0: {
        const c = this.cols[m.a].pop();
        this.found[SU[c]]++; this.foundTotal++;
        m.flip = this.flipAfter(m.a);
        break;
      }
      case 1: case 2: {
        m.w0 = this.w; m.r0 = this.rec;
        const c = this.T[m.p - 1];
        this.T.splice(m.p - 1, 1);
        this.w = m.p - 1;
        if (m.r) this.rec -= 1;
        if (m.k === 1) { this.found[SU[c]]++; this.foundTotal++; } else this.cols[m.b].push(c);
        m.c = c;
        break;
      }
      case 3: {
        const from = this.cols[m.a];
        const run = from.splice(m.at);
        for (const c of run) this.cols[m.b].push(c);
        m.n = run.length;
        m.flip = this.flipAfter(m.a);
        break;
      }
      case 4: {
        this.found[m.s]--; this.foundTotal--;
        this.cols[m.b].push(CARD(this.found[m.s] + 1, m.s));
        break;
      }
    }
  }

  undoMove(m) {
    switch (m.k) {
      case 0: {
        if (m.flip) this.down[m.a]++;
        this.found[SU[m.c]]--; this.foundTotal--;
        this.cols[m.a].push(m.c);
        break;
      }
      case 1: case 2: {
        if (m.k === 1) { this.found[SU[m.c]]--; this.foundTotal--; } else this.cols[m.b].pop();
        this.T.splice(m.p - 1, 0, m.c);
        this.w = m.w0; this.rec = m.r0;
        break;
      }
      case 3: {
        if (m.flip) this.down[m.a]++;
        const to = this.cols[m.b];
        const run = to.splice(to.length - m.n);
        for (const c of run) this.cols[m.a].push(c);
        break;
      }
      case 4: {
        this.cols[m.b].pop();
        this.found[m.s]++; this.foundTotal++;
        break;
      }
    }
  }

  /** Talon positions the draws can bring to the top: [p (1-based), recycled] pairs */
  reach() {
    const out = [];
    const n = this.T.length;
    if (!n) return out;
    const D = this.D, w = this.w;
    let seen = 0;
    if (w > 0) { out.push(w, 0); seen |= 1 << w; }
    let p = w;
    while (p < n) { p = Math.min(n, p + D); if (!(seen & (1 << p))) { out.push(p, 0); seen |= 1 << p; } }
    if (this.rec > 0) {
      for (let q = 0; q < n;) { q = Math.min(n, q + D); if (!(seen & (1 << q))) { out.push(q, 1); seen |= 1 << q; } }
    }
    return out;
  }

  /** Safe foundation moves, made at once; returns how many */
  autoplay() {
    let made = 0;
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < 7; i++) {
        const col = this.cols[i];
        if (!col.length) continue;
        const c = col[col.length - 1];
        if (this.fitsFound(c) && this.safe(c)) {
          const m = { k: 0, a: i, c };
          this.doMove(m); this.path.push(m); made++; again = true;
        }
      }
      if (this.w > 0) {
        const c = this.T[this.w - 1];
        if (this.fitsFound(c) && this.safe(c)) {
          const m = { k: 1, p: this.w, r: 0 };
          this.doMove(m); this.path.push(m); made++; again = true;
        }
      }
    }
    return made;
  }

  moves() {
    const out = [];
    const cols = this.cols, down = this.down;
    let firstEmpty = -1;
    for (let j = 0; j < 7; j++) if (!cols[j].length) { firstEmpty = j; break; }
    for (let i = 0; i < 7; i++) {
      const col = cols[i], len = col.length;
      if (!len) continue;
      const d = down[i];
      const top = col[len - 1];
      if (this.fitsFound(top)) out.push({ k: 0, a: i, c: top, pri: len - 1 === d && d > 0 ? 95 + d : len === 1 ? 62 : 58 });
      for (let at = d; at < len; at++) {
        const c = col[at];
        const reveal = at === d && d > 0;
        let pri;
        if (reveal) pri = 80 + d;
        else if (at === 0) { if (KR[c] === 13) continue; pri = 30; }
        else { if (!this.fitsFound(col[at - 1])) continue; pri = 66; }
        for (let j = 0; j < 7; j++) {
          if (j === i) continue;
          if (!cols[j].length && j !== firstEmpty) continue;
          if (this.fitsCol(c, j)) out.push({ k: 3, a: i, at, b: j, pri });
        }
      }
    }
    const reach = this.reach();
    for (let x = 0; x < reach.length; x += 2) {
      const p = reach[x], r = reach[x + 1];
      const c = this.T[p - 1];
      const cost = r ? 6 : 0;
      if (this.fitsFound(c)) out.push({ k: 1, p, r, pri: 70 - cost });
      for (let j = 0; j < 7; j++) {
        if (!cols[j].length && j !== firstEmpty) continue;
        if (this.fitsCol(c, j)) out.push({ k: 2, p, r, b: j, pri: (KR[c] === 13 ? 52 : 56) - cost });
      }
    }
    for (let s = 0; s < 4; s++) {
      const h = this.found[s];
      if (h < 3) continue;
      const c = CARD(h, s);
      const want = h - 1, red = RED[c];
      let useful = false;
      for (let i = 0; i < 7 && !useful; i++) {
        const col = cols[i];
        for (let at = down[i]; at < col.length; at++) if (KR[col[at]] === want && RED[col[at]] !== red) { useful = true; break; }
      }
      if (!useful) for (let x = 0; x < reach.length; x += 2) { const t = this.T[reach[x] - 1]; if (KR[t] === want && RED[t] !== red) { useful = true; break; } }
      if (!useful) continue;
      for (let j = 0; j < 7; j++) if (cols[j].length && this.fitsCol(c, j)) out.push({ k: 4, s, b: j, pri: 10 });
    }
    out.sort((a, b) => b.pri - a.pri);
    return out;
  }

  search() {
    if (this.foundTotal === 52) return true;
    if (++this.nodes > this.budget) { this.out = true; return false; }
    const mark = this.path.length;
    this.autoplay();
    if (this.foundTotal === 52) return true;
    const key = this.key();
    if (this.seen.has(key)) { this.unwind(mark); return false; }
    this.seen.add(key);
    const moves = this.moves();
    for (const m of moves) {
      this.doMove(m);
      this.path.push(m);
      if (this.search()) return true;
      this.path.pop();
      this.undoMove(m);
      if (this.out) break;
    }
    this.unwind(mark);
    return false;
  }

  unwind(mark) {
    while (this.path.length > mark) this.undoMove(this.path.pop());
  }
}

/**
 * Solves from a game state. Returns { won, exhausted (searched everything it would try and found no win), nodes, moves (the rules' own
 * moves, draws included, from this state to the win), passes (the passes through the stock the win uses) }. `passLimit`: solve as if only
 * that many passes were allowed in all.
 */
export function solve(state, { budget = 200000, passLimit = null } = {}) {
  if (state.won) return { won: true, exhausted: false, nodes: 0, moves: [], passes: state.pass };
  const s = new Search(state, { budget, passLimit });
  let won = false;
  try {
    won = s.search();
  } catch (error) {
    // A search too deep for the stack: treat as out of budget
    if (!(error instanceof RangeError)) throw error;
    s.out = true;
  }
  const result = { won, exhausted: !won && !s.out, nodes: s.nodes, moves: [], passes: state.pass };
  if (won) {
    result.moves = toRuleMoves(state, s.path);
    let st = state;
    for (const m of result.moves) st = applyRule(st, m).state;
    result.passes = st.pass;
  }
  return result;
}

/** The solver's macro moves as the rules' moves, from `state`: draws and turns of the waste spelt out */
export function toRuleMoves(state, path) {
  const out = [];
  let s = state;
  const push = (m) => {
    const r = applyRule(s, m);
    if (r.error) throw new Error(`solver move refused: ${r.error} ${JSON.stringify(m)}`);
    out.push(m);
    s = r.state;
  };
  for (const m of path) {
    if (m.k === 0) {
      const col = s.tab[m.a];
      const c = col[col.length - 1];
      push({ type: 'move', src: `t${m.a}`, at: col.length - 1, dst: `f${foundationFor(s, c)}`, card: c });
    } else if (m.k === 3) {
      push({ type: 'move', src: `t${m.a}`, at: m.at, dst: `t${m.b}`, card: s.tab[m.a][m.at] });
    } else if (m.k === 4) {
      const slot = s.found.findIndex((f) => f.length && (f[0] & 3) === m.s);
      push({ type: 'move', src: `f${slot}`, dst: `t${m.b}`, card: s.found[slot][s.found[slot].length - 1] });
    } else {
      const c = m.c;
      for (let guard = 0; s.waste[s.waste.length - 1] !== c; guard++) {
        if (guard > 200) throw new Error('solver: talon card never came up');
        push(s.stock.length ? { type: 'draw' } : { type: 'recycle' });
      }
      if (m.k === 1) push({ type: 'move', src: 'w', dst: `f${foundationFor(s, c)}`, card: c });
      else push({ type: 'move', src: 'w', dst: `t${m.b}`, card: c });
    }
  }
  return out;
}
