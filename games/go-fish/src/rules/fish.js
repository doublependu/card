// Go Fish, Pagat's rules (pagat.com/quartet/gofish.html), playing on until all 13 books are made (Pagat's own variant, the default
// here: Decision 8 of plan 1). Pure: runs in Node, in the robots' worker and in the page.
//
//   2-6 players; 7 cards each with 2 or 3 players, 5 with more. The rest is the stock.
//   On your turn, ask one player for a rank you hold ("Rivet, any 7s?"). If they have any, they hand you all of them, and you go again.
//   If not, they say "Go fish!" and you draw a card from the stock. If it's the rank you asked for, you show it and go again; if not, the
//   turn passes to your left (or, as a setting, to the player who said "Go fish").
//   Four of a kind is a book: it goes down in front of you at once. A player with no cards draws one on their turn, while the stock
//   lasts; with none to draw, their turn passes. The game ends when all 13 books are down, and most books wins (a tie shares it).
//   Pagat's quick ending (a setting): the game ends as soon as a player runs out of cards or the stock runs out.
//
// Moves: { type: 'ask', seat, target, rank } | { type: 'draw', seat } (no cards in hand, or nobody else holding any)

import { rankOf, packs } from '@card/shared/cards/ids.js';
import { shuffle, deal as dealCards } from '@card/shared/rules/deck.js';

export const DEFAULT_OPTIONS = { players: 4, ending: 'all', after: 'left' };
export const RANKS_COUNT = 13;

export const handSize = (players) => (players <= 3 ? 7 : 5);
export const ranksIn = (hand) => [...new Set(hand.map(rankOf))].sort((a, b) => a - b);
export const countRank = (hand, rank) => hand.filter((c) => rankOf(c) === rank).length;
export const booksMade = (state) => state.books.reduce((a, b) => a + b.length, 0);

/**
 * A new game. `deck` (optional) is the stacked order, top first: the hands are dealt from it one at a time from the dealer's left, and
 * the rest is the stock, top first.
 */
export function create(options = {}, rng, { deck = null, dealer = 0 } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const n = o.players;
  const cards = deck ? deck.slice() : shuffle(packs(1), rng);
  const first = (dealer + 1) % n;
  const { hands, rest } = dealCards(cards, n, handSize(n), first);
  // shown: cards in hands that everyone has seen (handed over, or a lucky draw), so everyone knows where they are
  const state = { n, options: o, dealer, hands, stock: rest.slice(), books: Array.from({ length: n }, () => []), shown: [], turn: first, over: false, winners: [], log: [] };
  // A hand dealt with four of a kind lays the book down at once
  const events = [];
  for (let s = 0; s < n; s++) layBooks(state, s, events);
  state.dealtBooks = events.map((e) => ({ seat: e.seat, rank: e.rank }));
  return state;
}

const next = (state, seat) => (seat + 1) % state.n;

/** The players `seat` may ask: everyone else holding cards */
export const targets = (state, seat) => state.hands.map((h, s) => s).filter((s) => s !== seat && state.hands[s].length);

/** Every legal move for `seat` */
export function legal(state, seat) {
  if (state.over || seat !== state.turn) return [];
  const hand = state.hands[seat];
  const ts = targets(state, seat);
  if (!hand.length || !ts.length) return state.stock.length ? [{ type: 'draw', seat }] : [];
  const moves = [];
  for (const rank of ranksIn(hand)) for (const target of ts) moves.push({ type: 'ask', seat, target, rank });
  return moves;
}

/** Why a move can't be made, or null */
export function check(state, m) {
  if (state.over) return 'The game is over.';
  if (m.seat !== state.turn) return 'It isn’t your turn.';
  const hand = state.hands[m.seat];
  if (m.type === 'ask') {
    if (!hand.length) return 'You have no cards: draw one from the stock.';
    if (!(m.target >= 0 && m.target < state.n) || m.target === m.seat) return 'Ask one of the other players.';
    if (!state.hands[m.target].length) return 'That player has no cards to give.';
    if (!countRank(hand, m.rank)) return 'You can only ask for a rank you hold.';
    return null;
  }
  if (m.type === 'draw') {
    if (!state.stock.length) return 'The stock is empty.';
    if (hand.length && targets(state, m.seat).length) return 'Ask a player for a rank you hold.';
    return null;
  }
  return 'Ask a player for a rank, or draw.';
}

/** Lays down every four of a kind in a seat's hand */
function layBooks(state, seat, events) {
  for (const rank of ranksIn(state.hands[seat])) {
    const cards = state.hands[seat].filter((c) => rankOf(c) === rank);
    if (cards.length < 4) continue;
    state.hands[seat] = state.hands[seat].filter((c) => rankOf(c) !== rank);
    state.shown = state.shown.filter((c) => rankOf(c) !== rank);
    state.books[seat].push(rank);
    events.push({ type: 'book', seat, rank, cards });
  }
}

/** The game ends: all 13 books down, or (the quick ending) a player out of cards or the stock gone */
function checkOver(state, events) {
  const done = booksMade(state) === RANKS_COUNT
    || (state.options.ending === 'quick' && (!state.stock.length || state.hands.some((h) => !h.length)));
  if (!done) return false;
  state.over = true;
  state.turn = -1;
  const best = Math.max(...state.books.map((b) => b.length));
  state.winners = state.books.map((b, s) => (b.length === best ? s : -1)).filter((s) => s >= 0);
  events.push({ type: 'over', winners: state.winners.slice(), books: state.books.map((b) => b.length), left: state.hands.map((h) => h.slice()) });
  return true;
}

/** The turn goes to `seat`, or on round the table to the first who can do something (cards to ask with, or a stock to draw from) */
function passTo(state, seat, events) {
  for (let k = 0; k < state.n; k++) {
    const s = (seat + k) % state.n;
    if (state.hands[s].length || state.stock.length) {
      state.turn = s;
      events.push({ type: 'turn', seat: s });
      return;
    }
  }
  state.turn = -1;
}

/** Applies a move: { state, events } or { error } */
export function apply(state0, m) {
  const error = check(state0, m);
  if (error) return { error };
  const state = structuredClone(state0);
  const events = [];
  const seat = m.seat;
  if (m.type === 'draw') {
    const card = state.stock.shift();
    state.hands[seat].push(card);
    events.push({ type: 'fish', seat, card, lucky: false });
    state.log.push({ type: 'draw', seat });
    layBooks(state, seat, events);
    if (checkOver(state, events)) return { state, events };
    // Drawing with no cards ends the turn; drawing because nobody else holds any lets you ask nobody, so it ends too
    passTo(state, next(state, seat), events);
    return { state, events };
  }
  // ask
  const { target, rank } = m;
  const given = state.hands[target].filter((c) => rankOf(c) === rank);
  events.push({ type: 'ask', seat, target, rank });
  if (given.length) {
    state.hands[target] = state.hands[target].filter((c) => rankOf(c) !== rank);
    state.hands[seat].push(...given);
    state.shown.push(...given.filter((c) => !state.shown.includes(c)));
    events.push({ type: 'give', seat: target, to: seat, rank, cards: given });
    state.log.push({ type: 'ask', seat, target, rank, got: given.length });
    layBooks(state, seat, events);
    if (checkOver(state, events)) return { state, events };
    // You go again (with no cards left, your next move is a draw; with nothing to draw, the turn passes)
    if (!state.hands[seat].length && !state.stock.length) passTo(state, next(state, seat), events);
    else events.push({ type: 'turn', seat, again: true });
    return { state, events };
  }
  events.push({ type: 'gofish', seat: target, to: seat, rank });
  if (!state.stock.length) {
    state.log.push({ type: 'ask', seat, target, rank, got: 0, fished: false });
    passTo(state, state.options.after === 'fisher' ? target : next(state, seat), events);
    return { state, events };
  }
  const card = state.stock.shift();
  state.hands[seat].push(card);
  const lucky = rankOf(card) === rank;
  if (lucky) state.shown.push(card);
  // A lucky draw is shown to everyone; any other stays the drawer's
  events.push({ type: 'fish', seat, card, lucky, rank });
  state.log.push({ type: 'ask', seat, target, rank, got: 0, fished: true, lucky });
  layBooks(state, seat, events);
  if (checkOver(state, events)) return { state, events };
  if (lucky && (state.hands[seat].length || state.stock.length)) events.push({ type: 'turn', seat, again: true });
  else passTo(state, state.options.after === 'fisher' ? target : next(state, seat), events);
  return { state, events };
}

/** What a seat may see: its own hand, the others' counts and books, the stock's size, and the public log */
export function view(state, seat) {
  return {
    seat, n: state.n, options: state.options, hand: state.hands[seat].slice(), counts: state.hands.map((h) => h.length),
    books: state.books.map((b) => b.slice()), stockCount: state.stock.length, turn: state.turn, over: state.over, winners: state.winners.slice(),
    log: state.log.slice()
  };
}

/** The cards of a book: the four of its rank */
export const bookCards = (rank) => [0, 1, 2, 3].map((s) => rank * 4 + s);

/** The game's scores: each seat's books */
export function score(state) {
  return state.over ? state.books.map((b) => b.length) : null;
}
