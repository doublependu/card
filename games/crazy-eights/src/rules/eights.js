// Crazy Eights, Pagat's classic rules (pagat.com/eights/crazy8s.html), with the common variants as options. Pure: runs in Node, in the
// robots' worker and in the page.
//
//   2-5 players; 5 cards each (7 for two). The rest is the stock; its top card turned up starts the discard pile (an 8 turned up is
//   buried in the stock and another turned).
//   On your turn, play a card matching the top card's rank or suit. An 8 plays on anything and you name the suit to follow.
//   If you can't, or won't, play: draw one card. If it can be played you may play it; otherwise your turn ends.
//   ("Draw until you can play" is an option.) An empty stock is made again from the discards, all but the top card.
//   The first to play their last card wins the hand and scores the cards left in the others' hands: 50 for an 8, 10 for a court card,
//   face value for the rest (ace 1). First to the target (100) wins the match. (Pagat leaves match scoring open: my pick.)
//   Party cards (an option): a queen skips the next player, an ace reverses the direction, a 2 makes the next player draw two unless they
//   play a 2 too, which passes on two more.
//
// Moves: { type: 'play', seat, card, suit? (for an 8) } | { type: 'draw', seat } | { type: 'pass', seat } (keep a card just drawn)

import { rankOf, suitOf, packs } from '@card/shared/cards/ids.js';
import { shuffle, deal as dealCards } from '@card/shared/rules/deck.js';

export const EIGHT = 6, QUEEN = 10, ACE = 12, TWO = 0;

export const DEFAULT_OPTIONS = { players: 4, draw: 'one', party: false, target: 100 };

export function cardPoints(card) {
  const r = rankOf(card);
  if (r === EIGHT) return 50;
  if (r >= 9 && r <= 11) return 10;
  if (r === ACE) return 1;
  return r + 2;
}

export const handPoints = (cards) => cards.reduce((a, c) => a + cardPoints(c), 0);
export const handSize = (players) => (players === 2 ? 7 : 5);

/** Can `card` go on the pile now? */
export function playable(card, state) {
  if (state.pending > 0) return rankOf(card) === TWO;
  if (rankOf(card) === EIGHT) return true;
  const top = state.discard[state.discard.length - 1];
  return suitOf(card) === state.suit || rankOf(card) === rankOf(top);
}

/**
 * A new hand. `deck` (optional) is the stacked order, top first: the hands are dealt from it one at a time from the dealer's left, then
 * the next card starts the discard pile.
 */
export function create(options = {}, rng, { deck = null, dealer = 0 } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const n = o.players;
  const cards = deck ? deck.slice() : shuffle(packs(1), rng);
  const first = (dealer + 1) % n;
  const { hands, rest } = dealCards(cards, n, handSize(n), first);
  const stock = rest.slice();
  let top = stock.shift();
  // An 8 turned up goes back into the stock, somewhere in the middle, and the next card is turned
  while (rankOf(top) === EIGHT && stock.length) {
    stock.splice(Math.floor(stock.length / 2), 0, top);
    top = stock.shift();
  }
  return {
    n, options: o, dealer, hands, stock, discard: [top], suit: suitOf(top), turn: first, dir: 1, pending: 0, drawn: null,
    drewThisTurn: 0, over: false, winner: -1, log: []
  };
}

const next = (state, seat, steps = 1) => (((seat + state.dir * steps) % state.n) + state.n) % state.n;

/** Every legal move for `seat` */
export function legal(state, seat) {
  if (state.over || seat !== state.turn) return [];
  const hand = state.hands[seat];
  const moves = [];
  const cards = state.drawn !== null && state.options.draw === 'one' ? [state.drawn] : hand;
  for (const c of cards) {
    if (!playable(c, state)) continue;
    if (rankOf(c) === EIGHT && state.pending === 0) for (let s = 0; s < 4; s++) moves.push({ type: 'play', seat, card: c, suit: s });
    else moves.push({ type: 'play', seat, card: c });
  }
  if (state.drawn !== null) moves.push({ type: 'pass', seat });
  else if (state.stock.length + state.discard.length > 1 || state.pending > 0) moves.push({ type: 'draw', seat });
  else if (!moves.length) moves.push({ type: 'pass', seat });
  return moves;
}

/** Why a move can't be made, or null */
export function check(state, m) {
  if (state.over) return 'The hand is over.';
  if (m.seat !== state.turn) return 'It isn’t your turn.';
  if (m.type === 'play') {
    if (!state.hands[m.seat].includes(m.card)) return 'That card isn’t in your hand.';
    if (state.drawn !== null && state.options.draw === 'one' && m.card !== state.drawn) return 'After drawing you can only play the card you drew.';
    if (state.pending > 0 && rankOf(m.card) !== TWO) return `Play a 2, or draw ${state.pending}.`;
    if (!playable(m.card, state)) return 'Match the suit or the rank, or play an 8.';
    if (rankOf(m.card) === EIGHT && (m.suit === undefined || m.suit < 0 || m.suit > 3)) return 'Name a suit for your 8.';
    return null;
  }
  if (m.type === 'draw') {
    if (state.drawn !== null) return 'You’ve drawn: play that card or keep it.';
    return null;
  }
  if (m.type === 'pass') {
    if (state.drawn === null && legal(state, m.seat).some((x) => x.type !== 'pass')) return 'You can play or draw.';
    return null;
  }
  return 'Play, draw or pass.';
}

/** Turns the discards (all but the top) into a new stock */
function refill(state, rng, events) {
  if (state.stock.length || state.discard.length <= 1) return;
  const top = state.discard.pop();
  state.stock = rng ? shuffle(state.discard, rng) : state.discard.slice().reverse();
  state.discard = [top];
  // `cards`: the new stock, top first (a room's dealing page gives them new stand-ins; pages are told only the count)
  events.push({ type: 'refill', count: state.stock.length, cards: state.stock.slice() });
}

function drawOne(state, seat, rng, events) {
  refill(state, rng, events);
  if (!state.stock.length) return null;
  const card = state.stock.shift();
  state.hands[seat].push(card);
  events.push({ type: 'draw', seat, card });
  return card;
}

function endTurn(state, seat, steps = 1) {
  state.drawn = null;
  state.drewThisTurn = 0;
  state.turn = next(state, seat, steps);
}

/** Applies a move: { state, events } or { error }. `rng` reshuffles the discards when the stock runs out. */
export function apply(state0, m, rng = null) {
  const error = check(state0, m);
  if (error) return { error };
  const state = structuredClone(state0);
  const events = [];
  const seat = m.seat;
  if (m.type === 'play') {
    state.hands[seat] = state.hands[seat].filter((c) => c !== m.card);
    state.discard.push(m.card);
    const r = rankOf(m.card);
    state.suit = r === EIGHT ? m.suit : suitOf(m.card);
    events.push({ type: 'play', seat, card: m.card, suit: state.suit, eight: r === EIGHT });
    state.log.push({ seat, type: 'play', card: m.card, suit: state.suit });
    if (!state.hands[seat].length) {
      state.over = true;
      state.winner = seat;
      state.turn = -1;
      const scores = state.hands.map((h, s) => (s === seat ? state.hands.reduce((a, hh, i) => a + (i === seat ? 0 : handPoints(hh)), 0) : 0));
      events.push({ type: 'over', winner: seat, scores, left: state.hands.map((h) => h.slice()) });
      return { state, events };
    }
    let steps = 1;
    if (state.options.party) {
      if (r === QUEEN) { steps = 2; events.push({ type: 'skip', seat: next(state, seat) }); }
      if (r === ACE && state.n > 2) { state.dir = -state.dir; events.push({ type: 'reverse', dir: state.dir }); }
      if (r === ACE && state.n === 2) { steps = 2; events.push({ type: 'skip', seat: next(state, seat) }); }
      if (r === TWO) { state.pending += 2; events.push({ type: 'pending', count: state.pending, seat: next(state, seat) }); }
    }
    endTurn(state, seat, steps);
    events.push({ type: 'turn', seat: state.turn });
    return { state, events };
  }
  if (m.type === 'draw') {
    if (state.pending > 0) {
      const count = state.pending;
      for (let k = 0; k < count; k++) drawOne(state, seat, rng, events);
      state.pending = 0;
      state.log.push({ seat, type: 'drawn', count, suit: -1 });
      endTurn(state, seat);
      events.push({ type: 'turn', seat: state.turn });
      return { state, events };
    }
    const top = state.discard[state.discard.length - 1];
    state.log.push({ seat, type: 'draw', suit: state.suit, rank: rankOf(top) });
    const card = drawOne(state, seat, rng, events);
    state.drewThisTurn++;
    if (card === null) {
      // Nothing left to draw: the turn passes
      endTurn(state, seat);
      events.push({ type: 'turn', seat: state.turn });
      return { state, events };
    }
    if (playable(card, state)) {
      state.drawn = card;
      return { state, events };
    }
    if (state.options.draw === 'until' && state.stock.length + state.discard.length > 1) {
      // Draw again: the same player's turn goes on, with no card held back
      return { state, events };
    }
    endTurn(state, seat);
    events.push({ type: 'turn', seat: state.turn });
    return { state, events };
  }
  // pass
  events.push({ type: 'pass', seat });
  endTurn(state, seat);
  events.push({ type: 'turn', seat: state.turn });
  return { state, events };
}

/** What a seat may see: its own hand, the others' counts, the pile, the stock's size, and the public log */
export function view(state, seat) {
  return {
    seat, n: state.n, options: state.options, hand: state.hands[seat].slice(), counts: state.hands.map((h) => h.length),
    top: state.discard[state.discard.length - 1], suit: state.suit, discardCount: state.discard.length, stockCount: state.stock.length,
    discard: state.discard.slice(), turn: state.turn, dir: state.dir, pending: state.pending, drawn: state.turn === seat ? state.drawn : null,
    over: state.over, winner: state.winner, log: state.log.slice(-60)
  };
}

/** The hand's scores (per seat): the winner gets everyone else's cards */
export function score(state) {
  if (!state.over) return null;
  return state.hands.map((h, s) => (s === state.winner ? state.hands.reduce((a, hh, i) => a + (i === s ? 0 : handPoints(hh)), 0) : 0));
}
