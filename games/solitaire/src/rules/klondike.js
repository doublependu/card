// Klondike, the solitaire most people mean (pagat.com/patience/klondike.html), with Windows-style standard scoring. Pure: runs in Node,
// in the solver's worker and in the page.
//
//   The deal: seven columns of 1 to 7 cards, the top card of each face up; the other 24 cards are the stock.
//   Build the columns down in alternating colours (a red 6 on a black 7). Any face-up card can move with the cards on it. Only a king
//   (with its run) fills an empty column. A face-down card turns up when it's uncovered.
//   The foundations build up by suit from the ace to the king. Their top cards may come back down to the columns.
//   The stock deals to the waste one card at a time (draw 1) or three (draw 3); only the waste's top card plays. An empty stock is made
//   again by turning the waste over, as many times as the passes allow (unlimited, 3 or 1 in Settings).
//   The game is won when all 52 cards are on the foundations.
//
// Scoring, Windows-style "standard": waste to a column 5, waste to a foundation 10, column to a foundation 10, turning a card 5, a
// foundation card back down -15, turning the waste over -100 in draw 1 (-20 in draw 3, from the fourth pass on), never below 0. The
// timer takes 2 points every 10 seconds, and a win over 30 seconds earns 700,000 / seconds as a bonus (timeScore, below).
//
// Cards are the shared ids 0-51 (rank * 4 + suit, ranks 2…A). Piles list their cards bottom first, so the top card is the last.
// Moves: { type: 'draw' } | { type: 'recycle' } | { type: 'move', src, at?, dst, card }, where src is 'w' (the waste's top card),
// 't0'…'t6' (a column, from index `at` to its top) or 'f0'…'f3' (a foundation's top card), and dst is 't0'…'t6' or 'f0'…'f3'.

import { cardText, SUIT_NAMES, RANK_NAMES } from '@card/shared/cards/ids.js';

export const DEFAULT_OPTIONS = { draw: 1, passes: 0 };
export const POINTS = { wasteToTab: 5, wasteToFound: 10, tabToFound: 10, turn: 5, foundToTab: -15, recycleOne: -100, recycleThree: -20 };

/** Klondike's rank: ace 1 up to king 13 */
export const kRank = (c) => { const r = (c % 54) >> 2; return r === 12 ? 1 : r + 2; };
export const suitOf = (c) => c & 3;
export const isRed = (c) => { const s = c & 3; return s === 1 || s === 2; };
const RANK_WORDS = ['', 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'];
export const rankWord = (k) => RANK_WORDS[k];
/** The card of Klondike rank k (1-13) and suit s */
export const cardOf = (k, s) => (k === 1 ? 12 : k - 2) * 4 + s;

/**
 * The deck for a deal number, top card first. Frozen: the baked list of winnable deals (src/bots/seeds.js) depends on it, so it uses its
 * own small generator (mulberry32) and Fisher-Yates rather than anything shared that might change.
 */
export function dealDeck(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = Math.floor((next() / 4294967296) * (i + 1));
    const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  return deck;
}

/**
 * A new game. The deck (top card first) comes from `deck` (stacked, for lessons and tests), else deal number `seed`, else a shuffle with
 * `rng`. It's dealt as at a real table: one card to each column left to right, then one to each column from the second, and so on; the
 * rest is the stock, its top the next card dealt.
 */
export function create(options = {}, rng = null, { deck = null, seed = null } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  o.draw = Number(o.draw) === 3 ? 3 : 1;
  o.passes = Number(o.passes) || 0;
  let cards;
  if (deck) cards = deck.slice();
  else if (seed !== null && seed !== undefined) cards = dealDeck(seed);
  else {
    cards = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const j = rng ? Math.floor((rng() / 4294967296) * (i + 1)) : Math.floor(Math.random() * (i + 1));
      const t = cards[i]; cards[i] = cards[j]; cards[j] = t;
    }
  }
  const tab = [[], [], [], [], [], [], []];
  let k = 0;
  for (let r = 0; r < 7; r++) for (let c = r; c < 7; c++) tab[c].push(cards[k++]);
  return {
    options: o, seed: seed ?? null, tab, down: [0, 1, 2, 3, 4, 5, 6], stock: cards.slice(28).reverse(), waste: [], found: [[], [], [], []],
    pass: 1, moves: 0, points: 0, tally: { wasteToTab: 0, wasteToFound: 0, tabToFound: 0, turn: 0, foundToTab: 0, recycle: 0 }, won: false
  };
}

/** Turns of the waste still allowed (Infinity when passes are unlimited) */
export const recyclesLeft = (s) => (s.options.passes ? Math.max(0, s.options.passes - s.pass) : Infinity);

const pileOf = (code) => code[0];
const indexOf = (code) => Number(code.slice(1));

/** Can card c go on column j? */
export function fitsColumn(s, c, j) {
  const col = s.tab[j];
  if (!col.length) return kRank(c) === 13;
  const top = col[col.length - 1];
  return kRank(top) === kRank(c) + 1 && isRed(top) !== isRed(c);
}

/** Can card c go on foundation slot k? */
export function fitsFoundation(s, c, k) {
  const f = s.found[k];
  if (!f.length) return kRank(c) === 1;
  return suitOf(f[0]) === suitOf(c) && f.length === kRank(c) - 1;
}

/** The foundation slot card c would go to (its suit's, or the first empty one for an ace), or -1 */
export function foundationFor(s, c) {
  for (let k = 0; k < 4; k++) if (s.found[k].length && suitOf(s.found[k][0]) === suitOf(c)) return fitsFoundation(s, c, k) ? k : -1;
  if (kRank(c) !== 1) return -1;
  return s.found.findIndex((f) => !f.length);
}

/** The cards a move takes from its source (bottom first) */
export function movingCards(s, m) {
  if (m.type !== 'move') return [];
  const p = pileOf(m.src);
  if (p === 'w') return s.waste.length ? [s.waste[s.waste.length - 1]] : [];
  if (p === 'f') { const f = s.found[indexOf(m.src)]; return f?.length ? [f[f.length - 1]] : []; }
  return s.tab[indexOf(m.src)]?.slice(m.at) ?? [];
}

/** Every legal move now. Aces list every empty foundation slot, kings every empty column. */
export function legal(s) {
  if (s.won) return [];
  const moves = [];
  if (s.stock.length) moves.push({ type: 'draw' });
  else if (s.waste.length && recyclesLeft(s) > 0) moves.push({ type: 'recycle' });
  const to = (c, src, at, skipCol = -1) => {
    for (let k = 0; k < 4; k++) if (fitsFoundation(s, c, k) && (src[0] !== 't' || at === s.tab[indexOf(src)].length - 1) && src[0] !== 'f') {
      moves.push({ type: 'move', src, ...(at !== undefined ? { at } : {}), dst: `f${k}`, card: c });
    }
    for (let j = 0; j < 7; j++) if (j !== skipCol && fitsColumn(s, c, j)) moves.push({ type: 'move', src, ...(at !== undefined ? { at } : {}), dst: `t${j}`, card: c });
  };
  if (s.waste.length) to(s.waste[s.waste.length - 1], 'w');
  for (let i = 0; i < 7; i++) {
    const col = s.tab[i];
    for (let at = s.down[i]; at < col.length; at++) to(col[at], `t${i}`, at, i);
  }
  for (let k = 0; k < 4; k++) if (s.found[k].length) to(s.found[k][s.found[k].length - 1], `f${k}`);
  return moves;
}

/** Why a move can't be made, in words a player understands, or null */
export function check(s, m) {
  if (s.won) return 'The game is won.';
  if (m.type === 'draw') {
    if (!s.stock.length) return s.waste.length && recyclesLeft(s) > 0 ? 'The stock is empty: tap it to turn the waste over.' : 'There are no cards left in the stock.';
    return null;
  }
  if (m.type === 'recycle') {
    if (s.stock.length) return 'There are still cards in the stock.';
    if (!s.waste.length) return 'There are no cards to turn over.';
    if (recyclesLeft(s) <= 0) return `That was your last pass through the stock (${s.options.passes === 1 ? 'one pass' : `${s.options.passes} passes`}, in Settings).`;
    return null;
  }
  if (m.type !== 'move' || typeof m.src !== 'string' || typeof m.dst !== 'string') return 'Draw, turn the waste over, or move a card.';
  const sp = pileOf(m.src), si = indexOf(m.src), dp = pileOf(m.dst), di = indexOf(m.dst);
  if (sp === 'w') { if (!s.waste.length) return 'The waste is empty.'; }
  else if (sp === 't') {
    const col = s.tab[si];
    if (!col) return 'No such column.';
    if (!(m.at >= 0 && m.at < col.length)) return 'There’s no card there.';
    if (m.at < s.down[si]) return 'That card is face down.';
  } else if (sp === 'f') { if (!s.found[si]?.length) return 'That foundation is empty.'; }
  else return 'Move a card from the waste, a column or a foundation.';
  const cards = movingCards(s, m);
  const c = cards[0];
  if (dp === 'f') {
    if (!(di >= 0 && di < 4)) return 'No such foundation.';
    if (sp === 'f') return 'That card is on a foundation already.';
    if (cards.length > 1) return 'Only one card at a time goes to a foundation: the top card of a column.';
    if (!fitsFoundation(s, c, di)) {
      const f = s.found[di];
      if (!f.length) return 'Only an ace starts a foundation.';
      if (suitOf(f[0]) !== suitOf(c)) return `This foundation is ${SUIT_NAMES[suitOf(f[0])]}: the foundations build up by suit.`;
      return `The foundations build up in order: the ${rankWord(f.length + 1)} of ${SUIT_NAMES[suitOf(c)]} goes here next.`;
    }
    return null;
  }
  if (dp === 't') {
    if (!(di >= 0 && di < 7)) return 'No such column.';
    if (sp === 't' && si === di) return 'That’s where it is already.';
    if (!fitsColumn(s, c, di)) {
      const col = s.tab[di];
      if (!col.length) return 'Only a king (with any cards on it) can fill an empty column.';
      const top = col[col.length - 1];
      const want = kRank(top) - 1;
      if (want < 1) return `Nothing goes on an ace in the columns: aces go to the foundations.`;
      return `Build down in alternating colours: the ${cardText(top)} takes a ${isRed(top) ? 'black' : 'red'} ${rankWord(want)}.`;
    }
    return null;
  }
  return 'Move it to a column or a foundation.';
}

const addPoints = (s, n) => { s.points = Math.max(0, s.points + n); };

/** Applies a move: { state, events } or { error } */
export function apply(s0, m) {
  const error = check(s0, m);
  if (error) return { error };
  const s = structuredClone(s0);
  const events = [];
  s.moves++;
  if (m.type === 'draw') {
    const cards = [];
    for (let k = 0; k < s.options.draw && s.stock.length; k++) { const c = s.stock.pop(); s.waste.push(c); cards.push(c); }
    events.push({ type: 'draw', cards });
    return { state: s, events };
  }
  if (m.type === 'recycle') {
    const count = s.waste.length;
    s.stock = s.waste.reverse();
    s.waste = [];
    s.pass++;
    const penalty = s.options.draw === 1 ? POINTS.recycleOne : s.pass > 3 ? POINTS.recycleThree : 0;
    addPoints(s, penalty);
    s.tally.recycle++;
    events.push({ type: 'recycle', count, points: penalty });
    return { state: s, events };
  }
  const sp = pileOf(m.src), si = indexOf(m.src), dp = pileOf(m.dst), di = indexOf(m.dst);
  let cards;
  if (sp === 'w') cards = [s.waste.pop()];
  else if (sp === 'f') cards = [s.found[si].pop()];
  else cards = s.tab[si].splice(m.at);
  if (dp === 'f') s.found[di].push(...cards);
  else s.tab[di].push(...cards);
  const key = sp === 'w' ? (dp === 'f' ? 'wasteToFound' : 'wasteToTab') : sp === 'f' ? 'foundToTab' : dp === 'f' ? 'tabToFound' : null;
  if (key) { addPoints(s, POINTS[key]); s.tally[key]++; }
  events.push({ type: 'move', cards, src: m.src, dst: m.dst, points: key ? POINTS[key] : 0 });
  if (sp === 't' && s.tab[si].length && s.down[si] >= s.tab[si].length) {
    s.down[si] = s.tab[si].length - 1;
    addPoints(s, POINTS.turn);
    s.tally.turn++;
    events.push({ type: 'flip', col: si, card: s.tab[si][s.tab[si].length - 1], points: POINTS.turn });
  }
  if (s.found.every((f) => f.length === 13)) {
    s.won = true;
    events.push({ type: 'won' });
  }
  return { state: s, events };
}

/** What a player can see: face-down cards are null; the waste (every card in it was seen); the stock's size */
export function view(s) {
  return {
    options: s.options, tab: s.tab.map((col, i) => col.map((c, k) => (k < s.down[i] ? null : c))), down: s.down.slice(),
    stockCount: s.stock.length, waste: s.waste.slice(), found: s.found.map((f) => f.slice()), pass: s.pass, recyclesLeft: recyclesLeft(s),
    moves: s.moves, points: s.points, won: s.won
  };
}

export const score = (s) => s.points;
export const facedown = (s) => s.down.reduce((a, b) => a + b, 0);
export const onFoundations = (s) => s.found.reduce((a, f) => a + f.length, 0);

/** The score with the timer: 2 points off every 10 seconds, and on a win over 30 seconds a bonus of 700,000 / seconds */
export function timeScore(points, seconds, won = false) {
  // Whole seconds, as the clock shows them: a win the clock calls 0:30 earns no bonus
  const sec = Math.floor(seconds);
  const penalty = 2 * Math.floor(sec / 10);
  const bonus = won && sec > 30 ? Math.floor(700000 / sec) : 0;
  return { penalty, bonus, total: Math.max(0, points - penalty) + bonus };
}

/** Every card face up, and nothing left to draw (or draw 1 with unlimited passes): the rest can only go up, so it can finish itself */
export function canAutoComplete(s) {
  if (s.won || s.down.some((d) => d > 0)) return false;
  return (!s.stock.length && !s.waste.length) || (s.options.draw === 1 && recyclesLeft(s) === Infinity);
}

/** The next move of the auto-complete: the lowest card that can go up, else draw (or turn the waste over) */
export function autoMove(s) {
  let best = null;
  const consider = (c, src, at) => {
    const k = foundationFor(s, c);
    if (k >= 0 && (!best || kRank(c) < kRank(best.card))) best = { type: 'move', src, ...(at !== undefined ? { at } : {}), dst: `f${k}`, card: c };
  };
  if (s.waste.length) consider(s.waste[s.waste.length - 1], 'w');
  s.tab.forEach((col, i) => { if (col.length) consider(col[col.length - 1], `t${i}`, col.length - 1); });
  if (best) return best;
  if (s.stock.length) return { type: 'draw' };
  if (s.waste.length && recyclesLeft(s) > 0) return { type: 'recycle' };
  return null;
}

/**
 * The cards still reachable from the stock and waste: every one with passes to spare in draw 1; otherwise those the remaining draws
 * and turns can bring to the top of the waste (draw 3 only reaches every third card of a pass).
 */
export function reachableTalon(s) {
  const T = s.waste.concat(s.stock.slice().reverse());
  const n = T.length, d = s.options.draw;
  const out = new Set();
  let w = s.waste.length;
  if (w > 0) out.add(T[w - 1]);
  let p = w;
  while (p < n) { p = Math.min(n, p + d); out.add(T[p - 1]); }
  if (recyclesLeft(s) > 0) {
    for (let q = 0; q < n;) { q = Math.min(n, q + d); out.add(T[q - 1]); }
  }
  return [...out];
}

/**
 * No way forward: nothing moves except the stock, and no card the stock can still bring up has anywhere to go. (A move that only
 * shuffles a run between two columns doesn't count.)
 */
export function stuck(s) {
  if (s.won) return false;
  for (const m of legal(s)) {
    if (m.type !== 'move') continue;
    if (m.src[0] === 't' && m.dst[0] === 't') {
      const i = indexOf(m.src);
      // Moving a whole run that turns a card, or a king off a pile, or a part run uncovering a card that can go up, is progress
      if (m.at === s.down[i] && (s.down[i] > 0 || kRank(m.card) !== 13)) return false;
      if (m.at > s.down[i] && foundationFor(s, s.tab[i][m.at - 1]) >= 0) return false;
      continue;
    }
    if (m.src[0] === 'f') continue;
    return false;
  }
  for (const c of reachableTalon(s)) {
    if (foundationFor(s, c) >= 0) return false;
    for (let j = 0; j < 7; j++) if (fitsColumn(s, c, j)) return false;
  }
  return true;
}

/** A move in words: 'the 7♥ onto the 8♠', 'the A♣ to the foundations', 'draw from the stock' */
export function describe(s, m) {
  if (m.type === 'draw') return s.options.draw === 3 ? 'draw three from the stock' : 'draw from the stock';
  if (m.type === 'recycle') return 'turn the waste over to make a new stock';
  const cards = movingCards(s, m);
  const c = cards[0];
  const what = cards.length > 1 ? `the ${cardText(c)} and the ${cards.length - 1 === 1 ? 'card' : `${cards.length - 1} cards`} on it` : `the ${cardText(c)}`;
  if (m.dst[0] === 'f') return `${what} to the foundations`;
  const col = s.tab[indexOf(m.dst)];
  if (!col.length) return `${what} to the empty column`;
  return `${what} onto the ${cardText(col[col.length - 1])}`;
}

export { cardText, RANK_NAMES };
