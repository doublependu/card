// The trick games' play: a leader plays, each player in turn follows, and the trick goes to whoever wins it, who leads the next. Pure:
// runs in Node. A play is an array of cards (one card in most games; Shengji's pairs, tractors and throws are several).
//
// Each game plugs in:
//   plays(state, seat) → [cards]          the legal plays (the follow rule); one-card games return [[card], …]
//   winner(trick, state) → seat           who wins a finished trick: trick = [{ seat, cards }] in play order
// and optionally:
//   trickSize(state) → number of plays in a trick (default: every player; bridge has four even with dummy)
//   nextTo(state, seat) → who plays after seat (default: seat + 1)
//   handOver(state) → boolean             (default: when the hands are empty)
//   onTrick(state, trick, winner, events) for scoring as tricks fall (Shengji's points)
//   valid(state, move) → null or a reason: checks a play directly, for games whose legal plays are too many to list (Shengji's follows
//                                         and throws); plays() then lists only some (the robots' and the hint's), and check() uses valid
//   replace(state, move, events) → cards  after the check, the cards actually played (a failed throw's smallest part); the rest stay
//                                         in the hand. Push any events of its own (the failed throw) onto events.
// Events: play { seat, cards, lead }, trick { winner, plays, number }, over; claim(state, { seat, tricks, side }) ends the play early.
//
// The play state, on the game's own state object:
//   hands[seat]   turn   leader   trick: [{ seat, cards }]   tricks: [{ plays, winner }]   won[seat]: tricks taken   over

import { holds, without, sameCards } from './combos.js';

export function trickTaking(spec) {
  const { plays, winner } = spec;
  const trickSize = spec.trickSize ?? ((state) => state.hands.length);
  const nextTo = spec.nextTo ?? ((state, seat) => (seat + 1) % state.hands.length);
  const handOver = spec.handOver ?? ((state) => state.hands.every((h) => h.length === 0));

  function start(state, leader) {
    Object.assign(state, { turn: leader, leader, trick: [], tricks: [], won: Array(state.hands.length).fill(0), over: false });
    return state;
  }

  function legal(state, seat) {
    if (state.over || seat !== state.turn) return [];
    return plays(state, seat).map((cards) => ({ type: 'play', seat, cards }));
  }

  function check(state, move) {
    if (state.over) return 'The hand is over.';
    if (move.seat !== state.turn) return 'It isn’t your turn.';
    if (move.type !== 'play' || !move.cards?.length) return 'Play a card.';
    if (!holds(state.hands[move.seat], move.cards)) return 'That isn’t in your hand.';
    if (spec.valid) return spec.valid(state, move);
    const ok = plays(state, move.seat).some((cards) => sameCards(cards, move.cards));
    if (!ok) return spec.whyNot?.(state, move) ?? 'You must follow suit.';
    return null;
  }

  function apply(state0, move) {
    const error = check(state0, move);
    if (error) return { error };
    const state = structuredClone(state0);
    const events = [];
    const cards = (spec.replace?.(state, move, events) ?? move.cards).slice();
    state.hands[move.seat] = without(state.hands[move.seat], cards);
    state.trick.push({ seat: move.seat, cards });
    events.push({ type: 'play', seat: move.seat, cards: cards.slice(), lead: state.trick.length === 1 });
    if (state.trick.length < trickSize(state)) {
      state.turn = nextTo(state, move.seat);
      return { state, events };
    }
    const w = winner(state.trick, state);
    state.won[w]++;
    state.tricks.push({ plays: state.trick, winner: w });
    events.push({ type: 'trick', winner: w, plays: state.trick, number: state.tricks.length });
    spec.onTrick?.(state, state.trick, w, events);
    state.trick = [];
    state.leader = w;
    state.turn = w;
    if (handOver(state)) {
      state.over = true;
      state.turn = -1;
      events.push({ type: 'over' });
    }
    return { state, events };
  }

  /**
   * Ends the play early: `seat` claims `tricks` of the tricks left and the other side takes the rest (a claim, or a concession with 0).
   * The trick in progress goes back to the hands first. side(seat) names a seat's partnership (default: seat % 2). The game checks
   * that the claim holds before it calls this.
   */
  function claim(state0, { seat, tricks, side = (s) => s % 2 }) {
    const state = structuredClone(state0);
    for (const p of state.trick) state.hands[p.seat].push(...p.cards);
    state.trick = [];
    const left = Math.max(...state.hands.map((h) => h.length));
    const other = state.hands.findIndex((_, x) => side(x) !== side(seat));
    state.won[seat] += tricks;
    state.won[other] += left - tricks;
    state.over = true;
    state.turn = -1;
    return { state, events: [{ type: 'claim', seat, tricks, left }, { type: 'over' }] };
  }

  return { start, legal, check, apply, claim };
}

/** The suit-following rule for one-card trick games: follow the led suit if you can, else anything. `suit(card)` may map trumps. */
export function followSuit(state, seat, suit) {
  const hand = state.hands[seat];
  if (!state.trick.length) return hand.map((c) => [c]);
  const led = suit(state.trick[0].cards[0]);
  const same = hand.filter((c) => suit(c) === led);
  return (same.length ? same : hand).map((c) => [c]);
}

/** The winner of a one-card trick: the highest trump if any was played, else the highest card of the led suit */
export function trickWinner(trick, { suit, rank, trump = -1 }) {
  const led = suit(trick[0].cards[0]);
  let best = trick[0];
  for (const p of trick.slice(1)) {
    const c = p.cards[0], b = best.cards[0];
    const cs = suit(c), bs = suit(b);
    if (cs === bs) { if (rank(c) > rank(b)) best = p; } else if (cs === trump && bs !== trump) best = p;
    else if (bs !== trump && bs !== led && cs === led) best = p;
  }
  return best.seat;
}
