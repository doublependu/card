// Set positions for the lessons and the tests: columns, runs off and the stock named by rank and suit ('K', '7s', '10h': spades when no
// suit is given), each mapped to a free card instance of that rank and suit in the suit mode. Every card not named fills the face-down
// places asked for by number and the stock, in a fixed shuffle; any left over go face down under those columns too.
import { CARDS, COLS, rankOf, suitIn } from './rules/spider.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

const RANKS = { A: 1, J: 11, Q: 12, K: 13 };
const SUITS = { c: 0, d: 1, h: 2, s: 3 };

/** 'K Q 7h' → [[13, 3], [12, 3], [7, 2]] */
export function parseNames(text) {
  return text.trim().split(/\s+/).filter(Boolean).map((t) => {
    const m = /^(A|K|Q|J|10|[2-9])([cdhs]?)$/i.exec(t);
    if (!m) throw new Error(`not a card: ${t}`);
    const r = m[1].toUpperCase();
    return [RANKS[r] ?? Number(r), SUITS[(m[2] || 's').toLowerCase()]];
  });
}

/** Takes a free instance of each named card from `pool` (a Set): the ids, bottom first */
export function take(pool, text, suits) {
  return parseNames(text).map(([k, suit]) => {
    for (const c of pool) if (rankOf(c) === k && suitIn(c, suits) === suit) { pool.delete(c); return c; }
    throw new Error(`no ${text} left in ${suits} suit${suits > 1 ? 's' : ''}`);
  });
}

/**
 * A state's piles from a spec: { tab: ten { down: n | 'cards', up: 'cards' } (a column not given: a few cards, the top one face up;
 * { up: '' }: empty), runs: n (runs off, of spades),
 * stock: 'cards' (its top first, then the rest) }. Sets s.tab, s.down, s.found and s.stock in place (as prepare(state) in a lesson).
 */
export function position(spec, id = 'position') {
  return (s) => {
    const suits = s.options.suits;
    const pool = new Set(CARDS);
    s.found = [];
    for (let r = 0; r < (spec.runs ?? 0); r++) s.found.push(take(pool, 'K Q J 10 9 8 7 6 5 4 3 2 A', suits));
    // A column not given is an ordinary one: face-down cards with the top one face up
    const cols = Array.from({ length: COLS }, (_, i) => spec.tab[i] ?? { down: 3 });
    const named = cols.map((col) => ({ down: typeof col.down === 'string' ? take(pool, col.down, suits) : col.down ?? 0, up: take(pool, col.up ?? '', suits) }));
    const top = take(pool, spec.stock ?? '', suits);
    const rest = shuffle([...pool], seededRng(`spider-${id}`));
    // The stock: the named top cards over others, `stockSize` in all (a multiple of ten: each deal takes ten)
    const stockSize = spec.stockSize ?? 50;
    const under = rest.splice(0, Math.max(0, stockSize - top.length));
    s.stock = [...under, ...top.reverse()];
    s.tab = [];
    s.down = [];
    for (const col of named) {
      const down = typeof col.down === 'number' ? rest.splice(0, col.down) : col.down;
      s.tab.push([...down, ...col.up]);
      s.down.push(down.length);
    }
    // Every card is somewhere: the ones left over go face down under the columns that asked for face-down cards by number
    const fill = named.map((col, i) => (typeof col.down === 'number' && col.down > 0 ? i : -1)).filter((i) => i >= 0);
    if (rest.length && !fill.length) throw new Error(`${rest.length} cards have no place: give a column face-down cards by number`);
    for (let k = 0; rest.length; k++) {
      const i = fill[k % fill.length];
      s.tab[i].unshift(rest.pop());
      s.down[i]++;
    }
    // A column with nothing face up shows its top card
    s.tab.forEach((c, i) => { if (c.length && s.down[i] >= c.length) s.down[i] = c.length - 1; });
  };
}
