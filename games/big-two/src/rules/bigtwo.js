// Big Two (Choh Dai Di), Pagat's main rules (pagat.com/climbing/bigtwo.html), with the common variants as options. Pure: runs in Node,
// in the robots' worker and in the page. The round of leading and following is the shared climbing engine; this file says what a set of
// cards is, what beats what, and how a hand is dealt and scored.
//
//   4 players, 13 cards each (3 players: 17 each, and the spare card to whoever holds the 3♦, or the 3♣ if the spare is the 3♦).
//   Ranks: 2 high, then A K Q … 4 3. Suits: ♠ > ♥ > ♣ > ♦. The 3♦ is the lowest card and the 2♠ the highest.
//   The holder of the 3♦ leads, and the first play must include it. Play goes anticlockwise.
//   A play is a single, a pair, a triple or a five-card hand; each player in turn beats the play on the table with a higher play of the
//   same number of cards, or passes. Passing doesn't stop you playing later in the round (the Indonesian rule, an option: it does).
//   When everyone else has passed, the last player to play leads any combination. The first to play all their cards wins the hand.
//   Singles: by rank, then suit. Pairs: by rank, then the higher card's suit. Triples: by rank.
//   Five-card hands, weakest to strongest: straight < flush < full house < four of a kind plus a card < straight flush.
//     Straights run A-2-3-4-5 (lowest), 2-3-4-5-6, 3-4-5-6-7 … up to 10-J-Q-K-A (highest), and don't turn the corner (J-Q-K-A-2 isn't
//     one); compared by the top card in that order, then its suit. Flushes by suit, then by the top card. Full houses by the triple.
//     Four of a kind by the four. Straight flushes as straights.
//   Penalties for the cards left when someone goes out: 1 a card for 1-9 cards, 2 a card for 10-12, 3 a card for 13 or more. The lowest
//   total wins the match when someone reaches the target.
//
// Moves: { type: 'play', seat, cards } | { type: 'pass', seat }

import { rankOf, suitOf, packs, makeCard, cardText, RANKS, SUITS } from '@card/shared/cards/ids.js';
import { shuffle, deal as dealCards } from '@card/shared/rules/deck.js';
import { climbing, findPlay } from '@card/shared/rules/climbing.js';
import { sameRank, choose, groupBy } from '@card/shared/rules/combos.js';

export const DEFAULT_OPTIONS = { players: 4, passFinal: false, target: 30 };
export const ALL = packs(1);

// --- rank order ---

/** The shared ids order suits ♣ ♦ ♥ ♠ (0-3); Big Two's order is ♦ < ♣ < ♥ < ♠ */
export const SUIT_RANK = [1, 0, 2, 3];
/** 3 → 0, 4 → 1 … K → 10, A → 11, 2 → 12 */
export const rankKey = (c) => (rankOf(c) + 12) % 13;
export const suitKey = (c) => SUIT_RANK[suitOf(c)];
/** A card's place in Big Two's order: 3♦ 0 … 2♠ 51 */
export const value = (c) => rankKey(c) * 4 + suitKey(c);
export const byValue = (a, b) => value(a) - value(b);
export const sortCards = (cards) => cards.slice().sort(byValue);
export const THREE_D = makeCard(1, 1);
export const THREE_C = makeCard(1, 0);
export const TWO_KEY = 12, ACE_KEY = 11;
/** The natural ranks (2 = 0 … A = 12) a straight may run along: A low or high, never through the corner */
export const STRAIGHT_RANKS = [12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const KINDS = ['straight', 'flush', 'fullhouse', 'quads', 'straightflush'];
export const KIND_NAMES = { straight: 'straight', flush: 'flush', fullhouse: 'full house', quads: 'four of a kind', straightflush: 'straight flush' };

// --- what a set of cards is ---

/** Which straight five cards make (0 for A-2-3-4-5 … 9 for 10-J-Q-K-A), or -1 */
export function straightSeq(cards) {
  if (cards.length !== 5) return -1;
  const ranks = new Set(cards.map(rankOf));
  if (ranks.size !== 5) return -1;
  for (let s = 0; s + 5 <= STRAIGHT_RANKS.length; s++) {
    let ok = true;
    for (let i = s; i < s + 5 && ok; i++) ok = ranks.has(STRAIGHT_RANKS[i]);
    if (ok) return s;
  }
  return -1;
}

const highest = (cards) => cards.reduce((a, b) => (value(b) > value(a) ? b : a));

/**
 * What a set of cards is: { type: 'single' | 'pair' | 'triple' | 'five', size, key, high, rank, kind (five), kindIndex (five), seq }
 * or null. Two plays of the same size compare by kindIndex, then key.
 */
export function classify(cards) {
  const n = cards.length;
  if (n === 1) return { type: 'single', size: 1, key: value(cards[0]), high: cards[0], rank: rankKey(cards[0]) };
  if (n === 2 || n === 3) {
    const r = rankOf(cards[0]);
    if (!cards.every((c) => rankOf(c) === r)) return null;
    const high = highest(cards);
    return n === 2 ? { type: 'pair', size: 2, key: value(high), high, rank: rankKey(high) } : { type: 'triple', size: 3, key: rankKey(high), high, rank: rankKey(high) };
  }
  if (n !== 5) return null;
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const seq = straightSeq(cards);
  const five = (kind, key, high, extra = {}) => ({ type: 'five', size: 5, kind, kindIndex: KINDS.indexOf(kind), key, high, rank: rankKey(high), ...extra });
  if (seq >= 0) {
    const top = cards.find((c) => rankOf(c) === STRAIGHT_RANKS[seq + 4]);
    return five(flush ? 'straightflush' : 'straight', seq * 4 + suitKey(top), top, { seq });
  }
  const groups = [...groupBy(cards, rankKey).values()].sort((a, b) => b.length - a.length);
  if (groups[0].length === 4) return five('quads', rankKey(groups[0][0]), highest(groups[0]), { kicker: groups[1][0] });
  if (groups[0].length === 3 && groups[1].length === 2) return five('fullhouse', rankKey(groups[0][0]), highest(groups[0]), { pair: rankKey(groups[1][0]) });
  if (flush) {
    const ranks = cards.map(rankKey).sort((a, b) => b - a);
    const key = suitKey(cards[0]) * 13 ** 5 + ranks.reduce((a, r) => a * 13 + r, 0);
    return five('flush', key, highest(cards));
  }
  return null;
}

/** Does play `a` beat play `b`? (both classify() results) */
export function beats(a, b) {
  if (!a || !b || a.size !== b.size) return false;
  if (a.size === 5 && a.kindIndex !== b.kindIndex) return a.kindIndex > b.kindIndex;
  return a.key > b.key;
}

/** Compares two plays of the same size, weakest first (for sorting) */
export const compareCombos = (a, b) => a.size - b.size || (a.kindIndex ?? 0) - (b.kindIndex ?? 0) || a.key - b.key;

const PLURALS = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'jacks', 'queens', 'kings', 'aces', '2s'];
/** '9s', 'kings', '2s', by rank key */
export const plural = (key) => PLURALS[key];
const rankText = (key) => RANKS[(key + 1) % 13];

/** In words: 'Pair of 9s, ♠ high', 'Flush, ♥ K high', 'Full house, 8s over 4s' */
export function describe(combo) {
  if (!combo) return '';
  const h = combo.high;
  switch (combo.kind ?? combo.type) {
    case 'single': return cardText(h);
    case 'pair': return `Pair of ${plural(combo.rank)}, ${SUITS[suitOf(h)]} high`;
    case 'triple': return `Three ${plural(combo.rank)}`;
    case 'straight': return `Straight, ${RANKS[STRAIGHT_RANKS[combo.seq]]} to ${cardText(h)}`;
    case 'flush': return `Flush, ${SUITS[suitOf(h)]} ${RANKS[rankOf(h)]} high`;
    case 'fullhouse': return `Full house, ${plural(combo.key)} over ${plural(combo.pair)}`;
    case 'quads': return `Four ${plural(combo.key)} and a ${rankText(rankKey(combo.kicker))}`;
    case 'straightflush': return `Straight flush, ${SUITS[suitOf(h)]} ${RANKS[STRAIGHT_RANKS[combo.seq]]} to ${RANKS[rankOf(h)]}`;
    default: return '';
  }
}

/** 'a single', 'a pair', 'a triple', 'a five-card hand': what follows a play of this size */
export const sizeWords = (size) => ['', 'a single', 'a pair', 'a triple', '', 'a five-card hand'][size] ?? `${size} cards`;

/** Why a set of cards isn't a play */
export function whyNotACombo(cards) {
  const n = cards.length;
  if (n === 4) return 'Four cards isn’t a play: four of a kind needs a fifth card with it.';
  if (n === 2) return 'A pair is two cards of the same rank.';
  if (n === 3) return 'A triple is three cards of the same rank.';
  if (n === 5) return 'Not a five-card hand: a straight, flush, full house, four of a kind plus a card, or straight flush.';
  return 'Play one card, a pair, a triple or five cards.';
}

// --- every play in a hand ---

/** Every five-card hand in `hand` */
export function fives(hand) {
  const out = [];
  if (hand.length < 5) return out;
  const byRank = groupBy(hand, rankOf);
  // Straights (and straight flushes): every choice of suit at each rank
  for (let s = 0; s + 5 <= STRAIGHT_RANKS.length; s++) {
    const cols = STRAIGHT_RANKS.slice(s, s + 5).map((r) => byRank.get(r));
    if (cols.some((c) => !c)) continue;
    const pick = (i, acc) => {
      if (i === 5) { out.push(acc.slice()); return; }
      for (const c of cols[i]) { acc.push(c); pick(i + 1, acc); acc.pop(); }
    };
    pick(0, []);
  }
  // Flushes that aren't straights
  for (const suited of groupBy(hand, suitOf).values()) {
    if (suited.length < 5) continue;
    for (const f of choose(suited, 5)) if (straightSeq(f) < 0) out.push(f);
  }
  // Full houses, and four of a kind with any fifth card
  const triples = sameRank(hand, 3, { key: rankKey, all: true });
  if (triples.length) {
    const pairs = sameRank(hand, 2, { key: rankKey, all: true });
    for (const t of triples) for (const p of pairs) if (p.key !== t.key) out.push(t.cards.concat(p.cards));
  }
  for (const q of sameRank(hand, 4, { key: rankKey })) for (const c of hand) if (rankKey(c) !== q.key) out.push(q.cards.concat([c]));
  return out;
}

/** Plays that compare equal (pairs with the same top card, full houses with the same triple) in a fixed order: by their cards */
function tieBreak(a, b) {
  for (let i = a.length - 1; i >= 0; i--) if (a[i] !== b[i]) return value(a[i]) - value(b[i]);
  return 0;
}

/** Every play in `hand` of `size` cards (0: every size), each sorted low to high, weakest play first */
export function allPlays(hand, size = 0) {
  const out = [];
  if (!size || size === 1) for (const c of hand) out.push([c]);
  if (!size || size === 2) for (const g of sameRank(hand, 2, { key: rankKey, all: true })) out.push(g.cards);
  if (!size || size === 3) for (const g of sameRank(hand, 3, { key: rankKey, all: true })) out.push(g.cards);
  if (!size || size === 5) out.push(...fives(hand));
  return out.map((cards) => { const s = sortCards(cards); return { cards: s, combo: classify(s) }; })
    .sort((a, b) => compareCombos(a.combo, b.combo) || tieBreak(a.cards, b.cards));
}

/** Every play from `hand` that beats `top` (a combo), or every lead when top is null: arrays of cards, weakest first */
export function plays(hand, top) {
  const list = allPlays(hand, top ? top.size : 0);
  return (top ? list.filter((p) => beats(p.combo, top)) : list).map((p) => p.cards);
}

/** The legal moves for a seat holding `hand`, with `top` ({ combo } or null) to beat and `must` (cards a first lead must hold) */
export function movesFor(hand, top, must, seat) {
  let options = plays(hand, top?.combo ?? null);
  if (must) options = options.filter((cards) => must.every((c) => cards.includes(c)));
  const moves = options.map((cards) => ({ type: 'play', seat, cards }));
  if (top) moves.push({ type: 'pass', seat });
  return moves;
}

// --- the round: the shared climbing engine ---

const mustLead = (state, seat) => (state.hands[seat].includes(THREE_D) ? [THREE_D] : null);

export const engine = climbing({
  classify: (cards) => classify(cards),
  beats,
  plays: (hand, top) => plays(hand, top),
  passFinal: (state) => !!state.options.passFinal,
  mustLead,
  mustLeadReason: () => 'The first play of the hand must include the 3♦.',
  notAPlay: (cards) => whyNotACombo(cards),
  doesNotBeat: (combo, top) => (combo.size !== top.size
    ? `The play to beat is ${sizeWords(top.size)}: play ${sizeWords(top.size)} that beats it, or pass.`
    : `${describe(combo)} doesn’t beat ${describe(top)}.`)
});

/** Penalty points for `n` cards left: 1 a card for 1-9, 2 a card for 10-12, 3 a card for 13 or more */
export const penalty = (n) => (n <= 0 ? 0 : n <= 9 ? n : n <= 12 ? 2 * n : 3 * n);

/**
 * A new hand. `deck` (optional) is the stacked order, top first: dealt one card at a time from the dealer's right (the next seat in
 * play order), 13 each (17 with three players, and the spare card after them). Seat order is play order.
 */
export function create(options = {}, rng, { deck = null, dealer = 0 } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const n = o.players;
  const cards = deck ? deck.slice() : shuffle(ALL.slice(), rng);
  const first = (dealer + 1) % n;
  const { hands, rest } = dealCards(cards, n, n === 3 ? 17 : 13, first);
  let spare = null;
  if (n === 3) {
    const card = rest[0];
    const holder = (c) => hands.findIndex((h) => h.includes(c));
    const to = card === THREE_D ? holder(THREE_C) : holder(THREE_D);
    hands[to].push(card);
    spare = { card, to };
  }
  const state = { n, options: o, dealer, hands, spare, played: [], log: [] };
  const leader = Math.max(0, hands.findIndex((h) => h.includes(THREE_D)));
  engine.start(state, leader);
  return state;
}

/** Every legal move for `seat` */
export const legal = (state, seat) => engine.legal(state, seat);

/** Why a move can't be made, or null */
export const check = (state, move) => engine.check(state, move);

/** Applies a move: { state, events } or { error } (never throws for an illegal move) */
export function apply(state0, move) {
  const res = engine.apply(state0, move);
  if (res.error) return res;
  const { state, events } = res;
  if (move.type === 'play') {
    const cards = sortCards(move.cards);
    state.played.push(...cards);
    state.log.push({ seat: move.seat, cards, combo: classify(cards), lead: state0.top === null });
    if (state.top) state.top.cards = cards;
    for (const e of events) if (e.type === 'play') { e.cards = cards; e.lead = state0.top === null; e.beat = state0.top ? { seat: state0.top.seat, combo: state0.top.combo } : null; }
  } else {
    state.log.push({ seat: move.seat, pass: true });
  }
  if (state.over) {
    state.winner = state.out[0];
    state.scores = score(state);
    const over = events.find((e) => e.type === 'over');
    if (over) Object.assign(over, { winner: state.winner, scores: state.scores, left: state.hands.map((h) => h.slice()) });
  }
  return { state, events };
}

/** What a seat may see: its own hand, the others' counts, everything played, and the round so far */
export function view(state, seat) {
  return {
    seat, n: state.n, options: state.options, hand: sortCards(state.hands[seat]), counts: state.hands.map((h) => h.length),
    top: state.top ? { seat: state.top.seat, cards: state.top.cards.slice(), combo: state.top.combo } : null,
    turn: state.turn, leads: state.leads, passed: state.passed.slice(), last: state.last.map((x) => (Array.isArray(x) ? x.slice() : x)),
    out: state.out.slice(), over: state.over, played: state.played.slice(), spare: state.spare, log: state.log.slice(-80),
    must: state.leads === 0 && !state.top && state.turn === seat ? mustLead(state, seat) : null
  };
}

/** The legal moves from a view (the same as legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  return movesFor(v.hand, v.top, v.must, v.seat);
}

/** The hand's penalties (per seat): the cards each still holds; 0 for the winner */
export function score(state) {
  if (!state.over) return null;
  return state.hands.map((h) => penalty(h.length));
}

/** The legal play matching a selection (any order), or null */
export const playFor = (moves, cards) => findPlay(moves, cards);

/** Why a selection can't be played now (in words), or null if it can */
export function whyNot(state, seat, cards) {
  if (!cards.length) return 'Choose some cards.';
  return check(state, { type: 'play', seat, cards });
}
