// Spider (pagat.com/patience/spider.html), with Microsoft's scoring. Pure: runs in Node, in the solver's worker and in the page.
//
//   104 cards (two packs) in ten columns: 6, 6, 6, 6, 5, 5, 5, 5, 5, 5, the top card of each face up. The other 50 are the stock.
//   Build down in the columns regardless of suit (a 7 on any 8). Only a run in one suit (8♠ 7♠ 6♠) moves together; any card, or such a
//   run, may go into an empty column. A face-down card turns up when it's uncovered.
//   A run of king down to ace in one suit goes off to the foundations by itself. Eight runs win.
//   The stock deals ten cards at a time, one onto each column, but only when no column is empty.
//   The suit modes: one suit is eight sets of spades; two suits are four of spades and four of hearts; four suits are two of each.
//
// Scoring, Microsoft-style: 500 to start, one off for every move (a deal and an undo too, and a move undone stays paid for), 100 for
// each run that goes off.
//
// Cards are table instances: the two packs' ids 0-51 and 54-105 (packs(2)), so each has a back of its pack's colour. A card's rank and
// suit come from its place in the 104 and the suit mode (index i = its place: rank i % 13 + 1, ace 1 to king 13; set i / 13, 0-7), not
// from the instance's own face: in one suit all eight sets are spades. faceFor() is the face the table shows for it.
// Piles list their cards bottom first, so a column's top card is the last.
// Moves: { type: 'deal' } | { type: 'move', src: 't0'…'t9', at (the first card's index in the column), dst: 't0'…'t9', card }.

import { packs, SUITS, SUIT_NAMES } from '@card/shared/cards/ids.js';

export const COLS = 10;
export const CARDS = packs(2);
export const DEFAULT_OPTIONS = { suits: 1 };
export const POINTS = { start: 500, move: -1, run: 100 };

const RANK_WORDS = ['', 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'];
const RANK_LETTERS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
/** The suits of the eight sets of 13, by mode (the shared suit numbers: clubs 0, diamonds 1, hearts 2, spades 3) */
const SET_SUITS = { 1: [3, 3, 3, 3, 3, 3, 3, 3], 2: [3, 3, 3, 3, 2, 2, 2, 2], 4: [3, 2, 1, 0, 3, 2, 1, 0] };

/** A card's place in the 104 */
export const indexOf = (c) => (c < 54 ? c : c - 2);
/** Spider's rank: ace 1 up to king 13 */
export const rankOf = (c) => (indexOf(c) % 13) + 1;
/** Its suit in a suit mode (1, 2 or 4) */
export const suitIn = (c, suits) => SET_SUITS[suits][Math.floor(indexOf(c) / 13)];
/** The face (shared ids: rank * 4 + suit, ranks 2…A) the table shows for card c in a suit mode */
export const faceFor = (c, suits) => { const k = rankOf(c); return (k === 1 ? 12 : k - 2) * 4 + suitIn(c, suits); };
export const rankWord = (k) => RANK_WORDS[k];
/** '7♠', '10♥' */
export const cardText = (c, suits) => `${RANK_LETTERS[rankOf(c)]}${SUITS[suitIn(c, suits)]}`;
export const suitName = (suit) => SUIT_NAMES[suit];
/** 'one suit', 'two suits', 'four suits' */
export const suitsLabel = (n) => (Number(n) === 4 ? 'four suits' : Number(n) === 2 ? 'two suits' : 'one suit');

const suitOf = (s, c) => suitIn(c, s.options.suits);

/**
 * The deck for a deal number and suit mode, top card first. Frozen: the baked list of winnable deals (src/bots/seeds.js) depends on it,
 * so it uses its own small generator (mulberry32) and Fisher-Yates rather than anything shared that might change. The suit mode
 * changes only which suits the cards are, not the order.
 */
export function dealDeck(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const deck = CARDS.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor((next() / 4294967296) * (i + 1));
    const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  return deck;
}

/** How many cards each column starts with */
export const START = [6, 6, 6, 6, 5, 5, 5, 5, 5, 5];

/**
 * A new game. The deck (top card first) comes from `deck` (stacked, for lessons and tests), else deal number `seed`, else a shuffle with
 * `rng` (uint32s). Dealt as at a table: one card to each column left to right, round and round, the first four getting the extra; the
 * other 50 are the stock, its top the next card dealt.
 */
export function create(options = {}, rng = null, { deck = null, seed = null } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  o.suits = [1, 2, 4].includes(Number(o.suits)) ? Number(o.suits) : 1;
  let cards;
  if (deck) cards = deck.slice();
  else if (seed !== null && seed !== undefined) cards = dealDeck(seed);
  else {
    cards = CARDS.slice();
    for (let i = cards.length - 1; i > 0; i--) {
      const j = rng ? Math.floor((rng() / 4294967296) * (i + 1)) : Math.floor(Math.random() * (i + 1));
      const t = cards[i]; cards[i] = cards[j]; cards[j] = t;
    }
  }
  const tab = Array.from({ length: COLS }, () => []);
  let k = 0;
  for (let r = 0; r < 6; r++) for (let i = 0; i < COLS; i++) if (r < START[i]) tab[i].push(cards[k++]);
  return {
    options: o, seed: seed ?? null, tab, down: START.map((n) => n - 1), stock: cards.slice(k).reverse(), found: [],
    moves: 0, tally: { moves: 0, deals: 0, runs: 0, turns: 0 }, won: false
  };
}

const col = (code) => Number(code.slice(1));

/** The index where column i's top run in one suit starts (its top card's index for a single card); the column's length when it's empty */
export function runStart(s, i) {
  const c = s.tab[i];
  if (!c.length) return 0;
  let a = c.length - 1;
  while (a > s.down[i] && rankOf(c[a - 1]) === rankOf(c[a]) + 1 && suitOf(s, c[a - 1]) === suitOf(s, c[a])) a--;
  return a;
}

/** Can card c (with whatever's on it) go on column j? */
export function fits(s, c, j) {
  const t = s.tab[j];
  return !t.length || rankOf(t[t.length - 1]) === rankOf(c) + 1;
}

/** The cards a move takes from its column (bottom first) */
export function movingCards(s, m) {
  return m.type === 'move' ? s.tab[col(m.src)]?.slice(m.at) ?? [] : [];
}

export const emptyColumns = (s) => s.tab.reduce((n, c) => n + (c.length ? 0 : 1), 0);
export const canDeal = (s) => s.stock.length > 0 && !s.tab.some((c) => !c.length);

/** Every legal move now: every card of each column's top run to every column it fits (each empty column too), and the deal */
export function legal(s) {
  if (s.won) return [];
  const moves = [];
  if (canDeal(s)) moves.push({ type: 'deal' });
  for (let i = 0; i < COLS; i++) {
    const c = s.tab[i];
    for (let at = runStart(s, i); at < c.length; at++) {
      for (let j = 0; j < COLS; j++) if (j !== i && fits(s, c[at], j)) moves.push({ type: 'move', src: `t${i}`, at, dst: `t${j}`, card: c[at] });
    }
  }
  return moves;
}

/** Why a move can't be made, in words a player understands, or null */
export function check(s, m) {
  if (s.won) return 'The game is won.';
  if (m.type === 'deal') {
    if (!s.stock.length) return 'There are no cards left in the stock.';
    if (s.tab.some((c) => !c.length)) return 'Fill every empty column first: a deal puts a card on each one.';
    return null;
  }
  if (m.type !== 'move' || typeof m.src !== 'string' || typeof m.dst !== 'string' || m.src[0] !== 't' || m.dst[0] !== 't') return 'Deal, or move a card or a run.';
  const si = col(m.src), di = col(m.dst);
  const c = s.tab[si];
  if (!c || !s.tab[di]) return 'No such column.';
  if (!(Number.isInteger(m.at) && m.at >= 0 && m.at < c.length)) return 'There’s no card there.';
  if (m.at < s.down[si]) return 'That card is face down.';
  if (si === di) return 'That’s where it is already.';
  if (m.at < runStart(s, si)) {
    // Which link breaks the run: the first card above `at` that isn't one lower in the same suit
    let k = m.at;
    while (k + 1 < c.length && rankOf(c[k]) === rankOf(c[k + 1]) + 1 && suitOf(s, c[k]) === suitOf(s, c[k + 1])) k++;
    const a = c[k], b = c[k + 1];
    return rankOf(a) !== rankOf(b) + 1
      ? `Only a run moves together: the ${cardText(b, s.options.suits)} isn’t one lower than the ${cardText(a, s.options.suits)}.`
      : `Only a run in one suit moves together: the ${cardText(b, s.options.suits)} isn’t the same suit as the ${cardText(a, s.options.suits)}.`;
  }
  if (!fits(s, c[m.at], di)) {
    const t = s.tab[di];
    const top = t[t.length - 1];
    if (rankOf(top) === 1) return 'Nothing goes on an ace.';
    return `Build down: the ${cardText(top, s.options.suits)} takes a ${rankWord(rankOf(top) - 1)}, of any suit.`;
  }
  return null;
}

/** A complete run, king down to ace in one suit, at the top of column i goes off; then the card under it turns up */
function sweep(s, i, events) {
  const c = s.tab[i];
  const n = c.length;
  if (n - s.down[i] < 13) return;
  const base = c[n - 13];
  if (rankOf(base) !== 13) return;
  const suit = suitOf(s, base);
  for (let k = n - 12; k < n; k++) if (rankOf(c[k]) !== rankOf(c[k - 1]) - 1 || suitOf(s, c[k]) !== suit) return;
  const run = c.splice(n - 13);
  s.found.push(run);
  s.tally.runs++;
  events.push({ type: 'run', col: i, cards: run, suit, points: POINTS.run });
  turn(s, i, events);
}

/** Column i's top card turns up if it's face down */
function turn(s, i, events) {
  if (s.tab[i].length && s.down[i] >= s.tab[i].length) {
    s.down[i] = s.tab[i].length - 1;
    s.tally.turns++;
    events.push({ type: 'flip', col: i, card: s.tab[i][s.tab[i].length - 1] });
  }
}

/** Applies a move: { state, events } or { error } */
export function apply(s0, m) {
  const error = check(s0, m);
  if (error) return { error };
  const s = structuredClone(s0);
  const events = [];
  s.moves++;
  if (m.type === 'deal') {
    const cards = [];
    for (let i = 0; i < COLS; i++) { const c = s.stock.pop(); s.tab[i].push(c); cards.push(c); }
    s.tally.deals++;
    events.push({ type: 'deal', cards });
    for (let i = 0; i < COLS; i++) sweep(s, i, events);
  } else {
    const si = col(m.src), di = col(m.dst);
    const cards = s.tab[si].splice(m.at);
    s.tab[di].push(...cards);
    s.tally.moves++;
    events.push({ type: 'move', cards, src: m.src, dst: m.dst });
    turn(s, si, events);
    sweep(s, di, events);
  }
  if (s.found.length === 8) {
    s.won = true;
    events.push({ type: 'won' });
  }
  return { state: s, events };
}

/** What a player can see: face-down cards are null; the stock's size */
export function view(s) {
  return {
    options: s.options, tab: s.tab.map((c, i) => c.map((x, k) => (k < s.down[i] ? null : x))), down: s.down.slice(), stockCount: s.stock.length,
    found: s.found.map((r) => r.slice()), moves: s.moves, won: s.won
  };
}

/**
 * Microsoft's score: 500, less a point for every move and undo made (`actions`: a move undone stays paid for), 100 for each run off;
 * never below 0. Without `actions`, the moves that made this state.
 */
export const score = (s, actions = s.moves) => Math.max(0, POINTS.start + POINTS.run * s.found.length + POINTS.move * actions);
export const facedown = (s) => s.down.reduce((a, b) => a + b, 0);
export const runsOff = (s) => s.found.length;
/** Cards home (on the foundations), for a race's board */
export const home = (s) => s.found.length * 13;
/** Deals left in the stock */
export const dealsLeft = (s) => s.stock.length / COLS;

/**
 * A move that gets somewhere (the solver's pruning, and stuck()): it turns a face-down card, empties a column, joins a card to one of
 * its suit when it wasn't on one, or uncovers a card that isn't on its natural place. Moves that only shuffle a run between two places
 * just as good don't count.
 */
export function useful(s, m) {
  if (m.type === 'deal') return true;
  const si = col(m.src), di = col(m.dst);
  const c = s.tab[si], dest = s.tab[di];
  const card = c[m.at];
  if (m.at === 0) return dest.length > 0;
  if (m.at === s.down[si]) return true;
  const under = c[m.at - 1];
  const natural = rankOf(under) === rankOf(card) + 1;
  const sameUnder = natural && suitOf(s, under) === suitOf(s, card);
  if (sameUnder) return false;
  const sameDest = dest.length > 0 && suitOf(s, dest[dest.length - 1]) === suitOf(s, card);
  if (sameDest) return true;
  if (natural) return false;
  return dest.length > 0;
}

/** No way forward: the stock is empty and no move gets anywhere */
export function stuck(s) {
  if (s.won) return false;
  if (s.stock.length) return false;
  return !legal(s).some((m) => useful(s, m));
}

/** A move in words: 'the 7♥ onto the 8♠', 'the 9♠ and the 2 cards on it to the empty column', 'deal a row from the stock' */
export function describe(s, m) {
  if (m.type === 'deal') return 'deal a row from the stock';
  const cards = movingCards(s, m);
  const what = cards.length > 1 ? `the ${cardText(cards[0], s.options.suits)} and the ${cards.length - 1 === 1 ? 'card' : `${cards.length - 1} cards`} on it` : `the ${cardText(cards[0], s.options.suits)}`;
  const t = s.tab[col(m.dst)];
  if (!t.length) return `${what} to the empty column`;
  return `${what} onto the ${cardText(t[t.length - 1], s.options.suits)}`;
}
