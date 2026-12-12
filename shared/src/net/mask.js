// What each page is sent: the dealing page masks the full state and each ruling's events for every viewer (each seat, and -1 for a page
// without one) through the game's room.js, and sends the change. A game's room.js gives:
//
//   cards(options) → the card ids in play          create(options, rng, { deck, dealer }) → the full state
//   apply(state, move, rng) → { state, events } | { error }       legal(state, seat)       view(state, seat) (what its robots see)
//   turn(state) → the seat to move, or -1          over(state)     scores(state) → each seat's points for the hand
//   holds(state, seat) → the cards in that seat's own hand (all it may be shown beyond what everyone is shown)
//   faceUp(state) → the cards lying face up now (all that may be shown to everyone): the pile, the plays, every hand once it's over
//   cardKeys: the state's and events' keys that hold a card or a list of cards
//   historyKeys: keys whose value is a record of what happened (a log naming cards as they were shown): no stand-in is swapped there
//   hidden(state, v) → the cards viewer v can't see at the deal, in the deal's order
//   see(event, v, aliases) → what the event shows to v (aliases.reveal) or puts back face down (aliases.hide)
//   mask(state, v, aliases) → the state as v's page holds it    maskEvent(event, v, aliases) → the event as v's page is told it
// and optionally:
//   result(state) → the hand's own record for the match (addHand(match, scores, result)): bridge's contract and tricks
//   open(state) → an open phase (Shengji's deal): any seat may move, not only the turn's, and apply(state, move, rng, { ts, start })
//     gets each move's server time and the deal's; openMove(full, { now, start, robots, persona }) → the table's own move (seat -1)
//     or a robot seat's when one is due, on the dealing page; tableMoves(state) → the table's moves, for the property tests
//   valid(state, move) → whether the rules take a robot's move, for a game whose legal() lists a spread of moves, not every one
//
// Crazy Eights' room.js is the example. The property tests (tests/room-props.mjs) check every game's: nothing leaks, and your choices
// on your page are the choices the dealing page accepts.

import { diff, patch, hashOf } from './diff.js';
import { swapIds } from './alias.js';

/** The viewers of a hand: every seat, and -1 (a page without a seat) */
export const viewersOf = (n) => [-1, ...Array.from({ length: n }, (_, s) => s)];

/** At the deal: each viewer's stand-ins, and its masked state */
export function startViews(game, full, aliases) {
  const out = new Map();
  for (const v of viewersOf(full.n)) {
    aliases.hide(v, game.hidden(full, v));
    aliases.take(v);
    out.set(v, game.mask(full, v, aliases));
  }
  return out;
}

/**
 * One viewer's update after a ruling: what the events show it (reveals and hides, in order), then the events and the state in the ids
 * its page holds once it has made the swaps. `last`: the masked state its page held before. Returns { swaps, shown, events, state, ops,
 * hash }: `ops` is the change from `last` (swapped) to `state`.
 */
export function maskUpdate(game, full, events, v, aliases, last) {
  for (const e of events) game.see(e, v, aliases);
  const { swaps, shown } = aliases.take(v);
  const masked = events.map((e) => game.maskEvent(e, v, aliases));
  const state = game.mask(full, v, aliases);
  const base = swapIds(last, swaps, game.cardKeys, game.historyKeys);
  return { swaps, shown, events: masked, state, ops: diff(base, state), hash: hashOf(state) };
}

/** A page's side: its masked state after an update (`swaps` then `ops`), or null if it doesn't come out as the dealing page's */
export function applyUpdate(game, last, { swaps, ops, hash }) {
  const state = patch(swapIds(last, swaps, game.cardKeys, game.historyKeys), ops);
  return hashOf(state) === hash ? state : null;
}

/** `value` with every card id mapped by `f`, wherever a key in `keys` holds a card or a list of cards, history aside (for the tests) */
export function mapCards(value, f, keys, history = new Set()) {
  const walk = (node, cardy) => {
    if (Array.isArray(node)) return node.map((n) => walk(n, cardy));
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(node)) out[k] = history.has(k) ? x : walk(x, keys.has(k) || (cardy && /^\d+$/.test(k)));
      return out;
    }
    return cardy && Number.isInteger(node) ? f(node) : node;
  };
  return walk(value, false);
}
