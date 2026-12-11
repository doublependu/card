// Blackjack in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Every card dealt to a player
// is face up, so only the dealer's hole card and the shoe are hidden: the simplest masking of the games. Each player plays their own
// seat against the house, in seat order on the clock; the dealing page runs the house and the shoe. Each hand is a fresh, committed
// shuffle (a continuous shuffler, as some casinos use), so there's no cut card in a room. The points add up hand after hand with no
// end. 1-5 seats. The page side is the offline controller (play.js), in room mode.

import { packs } from '@card/shared/cards/ids.js';
import { create, apply, legal, view, score, inPlay } from './rules/blackjack.js';

/** The game's options for a room's settings */
export const options = (s) => ({
  players: s.players, decks: Number(s.rules.decks ?? 2), h17: !!s.rules.h17, peek: s.rules.peek !== false, surrender: !!s.rules.surrender
});

/** The status line's verb: "Rivet to play" */
export const verb = 'play';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { BlackjackGame } = await import('./play.js');
  const o = options(page.net.settings);
  const ctl = new BlackjackGame(app, { mode: 'room', players: o.players, rules: o, me: -1 });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

const hole = (state) => (state.dealer.hole ? [state.dealer.cards[1]] : []);

export const ROOM = {
  seats: { min: 1, max: 5 },
  cardKeys: new Set(['shoe', 'discards', 'cards', 'card']),
  historyKeys: new Set(['log']),

  cards: (o) => packs(o.decks ?? 2),
  create: (o, rng, { deck }) => create(o, rng, { deck }),
  apply,
  legal,
  view,
  turn: (state) => (state.over ? -1 : state.turn),
  over: (state) => state.over,
  scores: (state) => score(state),
  holds: (state, seat) => state.spots[seat].hands.flatMap((h) => h.cards),
  faceUp: (state) => inPlay(state).filter((c) => !hole(state).includes(c)),

  hidden: (state) => [...hole(state), ...state.shoe],

  see(e, v, a) {
    if (e.type === 'card' || e.type === 'dealer' || e.type === 'reveal') a.reveal(v, e.card);
  },

  mask(state, v, a) {
    const { dealtEvents, ...rest } = state;
    // A hand that ended at the deal (the dealer's blackjack, or every seat's): the hole card is open and every card the dealer drew
    // is public, so each page gets the deal's events to play after the deal, as offline. Otherwise they'd say what the peek saw.
    const ended = state.over && dealtEvents ? { dealtEvents: dealtEvents.map((e) => ROOM.maskEvent(e, v, a)) } : {};
    return {
      ...rest,
      ...ended,
      shoe: a.list(v, state.shoe),
      discards: state.discards.slice(),
      dealer: { ...state.dealer, cards: a.list(v, state.dealer.cards) },
      spots: state.spots.map((s) => ({ ...s, hands: s.hands.map((h) => ({ ...h, cards: h.cards.slice() })) })),
      log: state.log.slice()
    };
  },

  maskEvent(e, v, a) {
    return 'card' in e ? { ...e, card: a.of(v, e.card) } : { ...e };
  }
};
