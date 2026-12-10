// Stand-ins: what a page holds for the cards it can't see. Each seat's page (and a page without a seat, as viewer -1) holds a masked state:
// the same shape as the full state, with every card it can't see replaced by a stand-in. A stand-in is a real card id that page hasn't
// seen, from the same pack (so the back colour is right in two-pack games), and it stays the same while the card stays hidden. So the
// table and the controllers know cards by id, as offline.
//
// For each viewer the dealing page keeps a one-to-one map from the hidden cards to stand-ins, both from the same hidden set. When a card
// shows to a viewer (played, drawn by them, turned up), and its stand-in was another id S, the card whose stand-in was the shown card's id
// takes S instead: the viewer's page swaps the two ids in its state and the two instances on its table, which can't be seen, since both are
// face down. Cards that were seen and go back face down (discards shuffled into a new stock) get stand-ins among themselves, at random.
//
// Stand-ins are handed out in the order the game lists the hidden cards (the deal's order) from a seeded shuffle of the hidden set, so two
// deals that differ only in cards a viewer can't see give that viewer the same masked state.

import { shuffle } from '../rules/deck.js';

const pack = (c) => (c >= 54 ? 1 : 0);
const NONE = new Set();

export class Aliases {
  /** rng: the dealing page's (its crypto rng in a room; seeded in tests) */
  constructor(rng) {
    this.rng = rng;
    // viewer → { to: Map real → stand-in, from: Map stand-in → real, swaps: [[stand-in, real]], shown: [cards shown since last taken],
    // batch: Map real → the hide() it was hidden by (what the viewer knows of a hidden card: which of those it is not, which it may be) }
    this.views = new Map();
  }

  view(v) {
    let x = this.views.get(v);
    if (!x) { x = { to: new Map(), from: new Map(), swaps: [], shown: [], batch: new Map(), batches: 0 }; this.views.set(v, x); }
    return x;
  }

  /** `hidden`: the cards viewer v can't see, in the order the game lists them; each gets a stand-in from among them */
  hide(v, hidden) {
    const x = this.view(v);
    const batch = ++x.batches;
    for (const p of [0, 1]) {
      const list = hidden.filter((c) => pack(c) === p && !x.to.has(c));
      const stands = shuffle(list.slice().sort((a, b) => a - b), this.rng);
      list.forEach((c, k) => { x.to.set(c, stands[k]); x.from.set(stands[k], c); x.batch.set(c, batch); });
    }
  }

  /** For the property tests: viewer v's hidden cards in groups it can't tell apart (by the hide() that hid them, and by pack) */
  groups(v) {
    const x = this.view(v);
    const out = new Map();
    for (const c of x.to.keys()) {
      const key = `${x.batch.get(c)}:${pack(c)}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(c);
    }
    return [...out.values()];
  }

  /** Whether viewer v can see card c */
  sees(v, c) {
    return !this.view(v).to.has(c);
  }

  /** What viewer v holds for card c: the card itself if it can see it, else its stand-in */
  of(v, c) {
    return this.view(v).to.get(c) ?? c;
  }

  /** A list of cards as viewer v holds them */
  list(v, cards) {
    const to = this.view(v).to;
    return cards.map((c) => to.get(c) ?? c);
  }

  /** Card c shows to viewer v (it stays shown to them). Records the swap their page makes, if its stand-in was another id. */
  reveal(v, c) {
    const x = this.view(v);
    const s = x.to.get(c);
    if (s === undefined) return;
    x.to.delete(c);
    x.from.delete(s);
    x.batch.delete(c);
    x.shown.push(c);
    if (s === c) return;
    // The card whose stand-in was c's own id takes s
    const other = x.from.get(c);
    x.from.delete(c);
    x.to.set(other, s);
    x.from.set(s, other);
    x.swaps.push([s, c]);
  }

  /** Since they were last taken: the swaps viewer v's page makes before the next update, and the cards shown to v */
  take(v) {
    const x = this.view(v);
    return { swaps: x.swaps.splice(0), shown: x.shown.splice(0) };
  }

  toJSON() {
    return [...this.views].map(([v, x]) => [v, [...x.to].map(([c, s]) => [c, s, x.batch.get(c)]), x.swaps, x.shown, x.batches]);
  }

  static from(json, rng) {
    const a = new Aliases(rng);
    for (const [v, to, swaps, shown, batches] of json ?? []) {
      const x = a.view(v);
      for (const [c, s, b] of to) { x.to.set(c, s); x.from.set(s, c); x.batch.set(c, b ?? 1); }
      x.swaps = swaps ?? [];
      x.shown = shown ?? [];
      x.batches = batches ?? 1;
    }
    return a;
  }

  /** For the property tests: the same stand-ins for cards renamed by `f` (one-to-one within each pack), drawing on `rng` from here on */
  renamed(f, rng = this.rng) {
    const a = new Aliases(rng);
    for (const [v, x] of this.views) {
      const y = a.view(v);
      for (const [c, s] of x.to) { y.to.set(f(c), s); y.from.set(s, f(c)); y.batch.set(f(c), x.batch.get(c)); }
      y.swaps = x.swaps.slice();
      y.shown = x.shown.map(f);
      y.batches = x.batches;
    }
    return a;
  }
}

/**
 * `value` (any JSON) with card ids a and b swapped, for each pair in order, wherever a key in `keys` holds a card or a list of cards.
 * What's under a key in `history` (a log of what happened, which names cards as they were shown) is left as it is.
 */
export function swapIds(value, pairs, keys, history = NONE) {
  if (!pairs.length) return value;
  const map = (c) => {
    let x = c;
    for (const [a, b] of pairs) x = x === a ? b : x === b ? a : x;
    return x;
  };
  const walk = (node, cardy) => {
    if (Array.isArray(node)) return node.map((n) => walk(n, cardy));
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = history.has(k) ? v : walk(v, keys.has(k) || (cardy && /^\d+$/.test(k)));
      return out;
    }
    return cardy && Number.isInteger(node) ? map(node) : node;
  };
  return walk(value, false);
}
