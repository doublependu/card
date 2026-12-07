// The climbing games' play: a round of leading and following. The leader plays any combination; each player after must beat the play on
// the table or pass. When everyone else has passed in a row, the last player to play leads a fresh round; if they've gone out, the lead
// passes on (to the next player still in, or as the game says: Guandan's partner takes it, "jiefeng"). Pure: runs in Node.
//
// Each game plugs in what a set of cards is and what beats what:
//   classify(cards, state) → { type, length, rank, ... } or null
//   beats(play, top, state) → boolean          (play and top are classify() results)
//   plays(hand, top, state) → [cards]           every legal play from `hand` that beats `top` (or leads, when top is null)
// and optionally:
//   passFinal(state) → boolean                  a pass is final for the round (Big Two's Indonesian rule)
//   leadAfterOut(state, seat) → seat            who leads when the round's winner has gone out (default: next player still in)
//   handOver(state) → boolean                   the hand ends (default: as soon as one player is out)
//   mustLead(state, seat) → [cards] | null      on the very first lead, a card that must be in it (Big Two's 3♦)
//
// The play state, kept on the game's own state object (the game adds its own fields alongside):
//   hands[seat]: card ids        turn: whose turn         top: { seat, cards, combo } | null, the play to beat
//   passes: passes since top     passed[seat]: has passed this round (for passFinal)
//   out: seats in the order they went out          last[seat]: what each did last this round, for the table ('pass' or cards)
//   leads: rounds started (0 until the first lead is played)       over: the hand is finished

import { holds, without, sameCards } from './combos.js';

const nextSeat = (s, n) => (s + 1) % n;

export function climbing(spec) {
  const { classify, beats, plays } = spec;
  const passFinal = spec.passFinal ?? (() => false);
  const handOver = spec.handOver ?? ((state) => state.out.length >= 1);
  const inPlay = (state, seat) => !state.out.includes(seat);

  function nextActive(state, from) {
    const n = state.hands.length;
    let s = from;
    for (let k = 0; k < n; k++) {
      s = nextSeat(s, n);
      if (!inPlay(state, s)) continue;
      if (state.top && passFinal(state) && state.passed[s]) continue;
      return s;
    }
    return -1;
  }

  const leadAfterOut = spec.leadAfterOut ?? ((state, seat) => nextActive(state, seat));

  /** Sets up the play fields on `state` (which must have `hands`), with `leader` to lead */
  function start(state, leader) {
    const n = state.hands.length;
    Object.assign(state, {
      turn: leader, top: null, passes: 0, passed: Array(n).fill(false), out: [], last: Array(n).fill(null), leads: 0, over: false
    });
    return state;
  }

  /** Why a move can't be made now, or null if it can */
  function check(state, move) {
    if (state.over) return 'The hand is over.';
    if (move.seat !== state.turn) return 'It isn’t your turn.';
    if (move.type === 'pass') {
      if (!state.top) return 'You lead this round: you can’t pass.';
      return null;
    }
    if (move.type !== 'play') return 'Play or pass.';
    const cards = move.cards ?? [];
    if (!cards.length) return 'Choose some cards first.';
    if (!holds(state.hands[move.seat], cards)) return 'Those aren’t all in your hand.';
    const must = state.leads === 0 && !state.top ? spec.mustLead?.(state, move.seat) : null;
    if (must && !must.every((c) => cards.includes(c))) return spec.mustLeadReason?.(state, must) ?? 'The first play must include the starting card.';
    const combo = classify(cards, state);
    if (!combo) return spec.notAPlay?.(cards, state) ?? 'That isn’t a combination you can play.';
    if (state.top && !beats(combo, state.top.combo, state)) return spec.doesNotBeat?.(combo, state.top.combo, state) ?? 'That doesn’t beat the play on the table.';
    return null;
  }

  /** Every legal move for `seat`: each play that beats the table, and pass when it's allowed */
  function legal(state, seat) {
    if (state.over || seat !== state.turn) return [];
    const top = state.top?.combo ?? null;
    let options = plays(state.hands[seat], top, state, seat);
    const must = state.leads === 0 && !state.top ? spec.mustLead?.(state, seat) : null;
    if (must) options = options.filter((cards) => must.every((c) => cards.includes(c)));
    const moves = options.map((cards) => ({ type: 'play', seat, cards }));
    if (state.top) moves.push({ type: 'pass', seat });
    return moves;
  }

  /** Applies a move: returns { state, events } or { error } (never throws for an illegal move) */
  function apply(state0, move) {
    const error = check(state0, move);
    if (error) return { error };
    const state = structuredClone(state0);
    const n = state.hands.length;
    const events = [];
    const seat = move.seat;
    if (move.type === 'play') {
      const combo = classify(move.cards, state);
      if (!state.top) { state.leads++; state.last = Array(n).fill(null); }
      state.hands[seat] = without(state.hands[seat], move.cards);
      state.top = { seat, cards: move.cards.slice(), combo };
      state.passes = 0;
      state.last[seat] = move.cards.slice();
      events.push({ type: 'play', seat, cards: move.cards.slice(), combo });
      if (!state.hands[seat].length) {
        state.out.push(seat);
        events.push({ type: 'out', seat, place: state.out.length });
      }
      if (handOver(state)) {
        state.over = true;
        state.turn = -1;
        events.push({ type: 'over', out: state.out.slice() });
        return { state, events };
      }
    } else {
      state.passes++;
      state.passed[seat] = true;
      state.last[seat] = 'pass';
      events.push({ type: 'pass', seat });
    }
    // Has everyone else passed? Those still in, other than the player on top, must each have passed once since the top play.
    const others = [];
    for (let s = 0; s < n; s++) if (s !== state.top.seat && inPlay(state, s)) others.push(s);
    // With passing final, those who passed earlier in the round are skipped and never pass again: the round is over once they all have
    if (state.passes >= others.length || (passFinal(state) && others.every((s) => state.passed[s]))) {
      const winner = state.top.seat;
      const leader = inPlay(state, winner) ? winner : leadAfterOut(state, winner);
      events.push({ type: 'round', winner, leader });
      state.top = null;
      state.passes = 0;
      state.passed = Array(n).fill(false);
      state.turn = leader;
      return { state, events };
    }
    state.turn = nextActive(state, seat);
    return { state, events };
  }

  return { start, check, legal, apply, nextActive, classify, beats, plays };
}

/** The same cards, whatever order: for matching a selection against legal plays */
export const findPlay = (moves, cards) => moves.find((m) => m.type === 'play' && sameCards(m.cards, cards)) ?? null;
