// Blackjack against the house, for points (plan 1, Decision 7): no money, no chips, no stake to choose. A hand is worth 1 point: a win
// scores +1, a blackjack +1½, a double makes it 2, each split hand counts on its own, and insurance costs ½. Pure: runs in Node, in the
// robots' worker and in the page.
//
// The default rules: two decks in a shoe, the dealer stands on soft 17 and peeks for blackjack, blackjack pays 3:2, double on any first
// two cards and after a split, split to 4 hands, split aces get one card each, insurance is offered, no surrender. Settings: one deck,
// the dealer hits soft 17, late surrender, and the European no-hole-card game (the dealer's second card comes after everyone has played,
// and a dealer blackjack then takes every bet on the table, doubles and splits too).
//
// The shoe carries over from hand to hand: `create` takes the last hand's shoe and discards. A cut card sits about 75% of the way in;
// when it comes out, the shoe is shuffled after that hand. (In a room each hand is a fresh, committed shuffle: room.js.)
//
// Seats 0..n-1 are the players; the house isn't a seat. Moves: { type: 'insurance', seat, take } while the dealer shows an ace, then
// { type: 'hit' | 'stand' | 'double' | 'split' | 'surrender', seat } for the seat's hand in play (state.hand).

import { rankOf, packs } from '@card/shared/cards/ids.js';
import { shuffle } from '@card/shared/rules/deck.js';

export const DEFAULT_OPTIONS = {
  players: 3, decks: 2, h17: false, peek: true, das: true, maxHands: 4, hitSplitAces: false, insurance: true, surrender: false, bj: 1.5,
  penetration: 0.75
};

/** A card's count: 2-10 as marked, picture cards 10, an ace 11 (or 1) */
export const valueOf = (c) => { const r = rankOf(c); return r === 12 ? 11 : r >= 8 ? 10 : r + 2; };

/** A hand's total, and whether it's soft (an ace counted as 11) */
export function total(cards) {
  let t = 0, aces = 0;
  for (const c of cards) { const v = valueOf(c); t += v === 11 ? 1 : v; if (v === 11) aces++; }
  const soft = aces > 0 && t + 10 <= 21;
  return { total: soft ? t + 10 : t, soft };
}

/** "Soft 17", "Hard 12", "21", "Bust (24)" */
export function totalText(cards) {
  const { total: t, soft } = total(cards);
  if (t > 21) return `Bust (${t})`;
  return soft && t < 21 ? `Soft ${t}` : String(t);
}

/** A natural: two cards making 21, not after a split */
export const isBlackjack = (hand) => !hand.split && hand.cards.length === 2 && total(hand.cards).total === 21;
const dealerBlackjack = (cards) => cards.length === 2 && total(cards).total === 21;

const newHand = (cards, extra = {}) => ({ cards, bet: 1, split: false, aces: false, done: false, surrendered: false, ...extra });

/**
 * A new hand. `shoe`/`discards`: the last hand's (offline), or `deck` (a room's fresh shuffle, top first); none, a fresh shoe. `reshuffle`:
 * the cut card came out last hand, so everything goes back in and is shuffled.
 */
export function create(options = {}, rng, { deck = null, shoe = null, discards = [], reshuffle = false } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const n = o.players;
  let fresh = false;
  let cards;
  if (deck) { cards = deck.slice(); fresh = true; }
  else if (shoe && !reshuffle) cards = shoe.slice();
  else { cards = shuffle(packs(o.decks), rng); fresh = true; discards = []; }
  const all = o.decks * 52;
  const state = {
    n, options: o, shoe: cards, discards: fresh ? [] : discards.slice(), cutLeft: Math.round(all * (1 - o.penetration)), reshuffle: false,
    fresh, dealer: { cards: [], hole: false }, spots: Array.from({ length: n }, () => ({ hands: [], insurance: null })),
    phase: 'deal', turn: -1, hand: 0, over: false, results: null, log: []
  };
  // One card each, the dealer's up card; a second each, and the dealer's hole card (none in the no-hole-card game)
  for (let s = 0; s < n; s++) state.spots[s].hands.push(newHand([draw(state)]));
  state.dealer.cards.push(draw(state));
  for (let s = 0; s < n; s++) state.spots[s].hands[0].cards.push(draw(state));
  if (o.peek) { state.dealer.cards.push(draw(state)); state.dealer.hole = true; }
  for (const spot of state.spots) if (isBlackjack(spot.hands[0])) spot.hands[0].done = true;
  const events = [];
  begin(state, events);
  state.dealtEvents = events;
  return state;
}

/** The top card of the shoe; the cut card coming out marks the shoe for shuffling after the hand */
function draw(state) {
  const c = state.shoe.shift();
  if (state.shoe.length <= state.cutLeft) state.reshuffle = true;
  return c;
}

/** After the deal: insurance if the dealer shows an ace, then the peek, then the first seat to play */
function begin(state, events) {
  const up = state.dealer.cards[0];
  if (valueOf(up) === 11 && state.options.insurance && state.n > 0) {
    state.phase = 'insurance';
    state.turn = 0;
    events.push({ type: 'turn', seat: 0, phase: 'insurance' });
    return;
  }
  afterInsurance(state, events);
}

function afterInsurance(state, events) {
  // The peek: with a ten or an ace showing, the dealer checks the hole card; a blackjack ends the hand at once
  if (state.options.peek && valueOf(state.dealer.cards[0]) >= 10) {
    const bj = dealerBlackjack(state.dealer.cards);
    events.push({ type: 'peek', blackjack: bj });
    if (bj) { reveal(state, events); settle(state, events); return; }
  }
  state.phase = 'play';
  state.turn = -1;
  nextSeat(state, events, 0);
}

/** The next seat from `from` with a hand to play; none left, the dealer plays */
function nextSeat(state, events, from) {
  for (let s = from; s < state.n; s++) {
    const k = state.spots[s].hands.findIndex((h) => !h.done);
    if (k >= 0) {
      state.turn = s;
      state.hand = k;
      events.push({ type: 'turn', seat: s, hand: k, phase: 'play' });
      return;
    }
  }
  dealerPlays(state, events);
}

/** The seat's next hand to play (a split hand gets its second card as it comes up), or the next seat */
function nextHand(state, events) {
  const seat = state.turn;
  const spot = state.spots[seat];
  for (let k = state.hand + 1; k < spot.hands.length; k++) {
    const h = spot.hands[k];
    if (h.done) continue;
    state.hand = k;
    if (h.cards.length === 1) {
      const c = draw(state);
      h.cards.push(c);
      events.push({ type: 'card', seat, hand: k, card: c });
      if (finishedSplitAce(state, h) || total(h.cards).total === 21) { h.done = true; continue; }
    }
    events.push({ type: 'turn', seat, hand: k, phase: 'play' });
    return;
  }
  nextSeat(state, events, seat + 1);
}

/** A split ace with its one card is finished, unless aces may be hit (or it drew another ace it may split again) */
const finishedSplitAce = (state, h) => h.aces && !state.options.hitSplitAces && !(valueOf(h.cards[1]) === 11 && canResplit(state));
const canResplit = (state) => state.options.resplitAces && state.spots[state.turn].hands.length < state.options.maxHands;

function reveal(state, events) {
  if (state.dealer.hole) {
    state.dealer.hole = false;
    events.push({ type: 'reveal', card: state.dealer.cards[1] });
  }
}

/** The dealer turns the hole card (or draws a second card) and draws to 17, standing on soft 17 unless the rules say hit */
function dealerPlays(state, events) {
  state.phase = 'dealer';
  state.turn = -1;
  reveal(state, events);
  const d = state.dealer.cards;
  if (d.length < 2) { const c = draw(state); d.push(c); events.push({ type: 'dealer', card: c }); }
  // Nothing left to play for (every hand bust or surrendered, or a natural paid): the dealer doesn't draw
  const live = state.spots.some((s) => s.hands.some((h) => !h.surrendered && total(h.cards).total <= 21 && !isBlackjack(h)));
  if (live && !dealerBlackjack(d)) {
    for (;;) {
      const { total: t, soft } = total(d);
      if (t > 17 || (t === 17 && !(soft && state.options.h17))) break;
      const c = draw(state);
      if (c === undefined) break;
      d.push(c);
      events.push({ type: 'dealer', card: c });
    }
  }
  settle(state, events);
}

/** Each hand against the dealer's: the points each seat wins or loses */
export function handResult(hand, dealerCards, options) {
  const bet = hand.bet;
  const d = total(dealerCards).total;
  const dbj = dealerBlackjack(dealerCards);
  // Late surrender: half back once the dealer is known not to hold blackjack. With the peek that's before you play; in the
  // no-hole-card game a dealer blackjack still takes the whole point
  if (hand.surrendered) return dbj ? -bet : -0.5;
  if (isBlackjack(hand)) return dbj ? 0 : options.bj;
  // The no-hole-card game: a dealer blackjack takes every bet, doubles and splits too; with the peek, only the hands the peek missed
  if (dbj) return -bet;
  const p = total(hand.cards).total;
  if (p > 21) return -bet;
  if (d > 21 || p > d) return bet;
  return p === d ? 0 : -bet;
}

function settle(state, events) {
  const dbj = dealerBlackjack(state.dealer.cards);
  state.results = state.spots.map((spot) => {
    const hands = spot.hands.map((h) => handResult(h, state.dealer.cards, state.options));
    const insurance = spot.insurance ? (dbj ? 1 : -0.5) : 0;
    return { hands, insurance, total: hands.reduce((a, x) => a + x, 0) + insurance };
  });
  state.phase = 'over';
  state.over = true;
  state.turn = -1;
  events.push({ type: 'over', dealer: total(state.dealer.cards).total, blackjack: dbj, results: state.results.map((r) => r.total) });
}

/** Every legal move for `seat` */
export function legal(state, seat) {
  if (state.over || seat !== state.turn) return [];
  if (state.phase === 'insurance') return [{ type: 'insurance', seat, take: false }, { type: 'insurance', seat, take: true }];
  if (state.phase !== 'play') return [];
  const spot = state.spots[seat];
  const h = spot.hands[state.hand];
  const o = state.options;
  const moves = [{ type: 'stand', seat }];
  const two = h.cards.length === 2;
  const aceLocked = h.aces && !o.hitSplitAces;
  if (!aceLocked) moves.push({ type: 'hit', seat });
  if (two && !aceLocked && (!h.split || o.das)) moves.push({ type: 'double', seat });
  if (two && valueOf(h.cards[0]) === valueOf(h.cards[1]) && spot.hands.length < o.maxHands && (!h.aces || o.resplitAces)) moves.push({ type: 'split', seat });
  if (o.surrender && two && spot.hands.length === 1) moves.push({ type: 'surrender', seat });
  return moves;
}

/** Why a move can't be made, or null */
export function check(state, m) {
  if (state.over) return 'The hand is over.';
  if (m.seat !== state.turn) return 'It isn’t your turn.';
  if (!legal(state, m.seat).some((x) => x.type === m.type && (m.type !== 'insurance' || typeof m.take === 'boolean'))) {
    if (m.type === 'double') return 'You may only double on your first two cards.';
    if (m.type === 'split') return 'You may only split two cards of the same value.';
    if (m.type === 'surrender') return 'Surrender is only on your first two cards (and only when the rules allow it).';
    return 'You can’t do that now.';
  }
  return null;
}

const clone = (s) => ({
  ...s, shoe: s.shoe.slice(), discards: s.discards.slice(), dealer: { ...s.dealer, cards: s.dealer.cards.slice() },
  spots: s.spots.map((x) => ({ ...x, hands: x.hands.map((h) => ({ ...h, cards: h.cards.slice() })) })), log: s.log.slice()
});

/** Applies a move: { state, events } or { error } */
export function apply(state0, m) {
  const error = check(state0, m);
  if (error) return { error };
  const state = clone(state0);
  delete state.dealtEvents;
  const events = [];
  const seat = m.seat;
  if (m.type === 'insurance') {
    state.spots[seat].insurance = m.take ? 0.5 : 0;
    state.log.push({ type: 'insurance', seat, take: !!m.take });
    events.push({ type: 'insurance', seat, take: !!m.take });
    if (seat + 1 < state.n) { state.turn = seat + 1; events.push({ type: 'turn', seat: seat + 1, phase: 'insurance' }); }
    else afterInsurance(state, events);
    return { state, events };
  }
  const spot = state.spots[seat];
  const h = spot.hands[state.hand];
  state.log.push({ type: m.type, seat, hand: state.hand });
  events.push({ type: m.type, seat, hand: state.hand });
  if (m.type === 'stand') {
    h.done = true;
  } else if (m.type === 'surrender') {
    h.surrendered = true;
    h.done = true;
  } else if (m.type === 'hit' || m.type === 'double') {
    if (m.type === 'double') h.bet = 2;
    const c = draw(state);
    h.cards.push(c);
    events.push({ type: 'card', seat, hand: state.hand, card: c });
    const t = total(h.cards).total;
    if (t > 21) events.push({ type: 'bust', seat, hand: state.hand, total: t });
    if (m.type === 'double' || t >= 21) h.done = true;
  } else if (m.type === 'split') {
    const aces = valueOf(h.cards[0]) === 11;
    const second = h.cards.pop();
    h.split = true;
    h.aces = aces;
    spot.hands.splice(state.hand + 1, 0, newHand([second], { split: true, aces }));
    // The first hand gets its second card now; the other when it comes up
    const c = draw(state);
    h.cards.push(c);
    events.push({ type: 'card', seat, hand: state.hand, card: c });
    if (finishedSplitAce(state, h) || total(h.cards).total === 21) h.done = true;
  }
  if (h.done) nextHand(state, events);
  return { state, events };
}

/** What a seat sees: every card dealt face up, not the dealer's hole card nor the shoe; how many cards are left and the discards */
export function view(state, seat) {
  const d = state.dealer.cards;
  return {
    seat, n: state.n, options: state.options, phase: state.phase, turn: state.turn, hand: state.hand, over: state.over,
    dealer: state.dealer.hole ? [d[0]] : d.slice(), spots: state.spots.map((s) => ({ insurance: s.insurance, hands: s.hands.map((h) => ({ ...h, cards: h.cards.slice() })) })),
    shoeCount: state.shoe.length, discards: state.discards.slice(), log: state.log.slice(), results: state.results
  };
}

/** Every card on the table this hand (they go to the discard tray after it) */
export const inPlay = (state) => [...state.spots.flatMap((s) => s.hands.flatMap((h) => h.cards)), ...state.dealer.cards];

/** The game's scores: each seat's points this hand */
export function score(state) {
  return state.over ? state.results.map((r) => r.total) : null;
}
