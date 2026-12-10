// Go Fish in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands and the
// stock. Shown to everyone: every ask and its answer, the cards handed over (they stay known in the hand that took them), a lucky draw,
// each book, and every hand at the end. A card fished from the stock is shown only to the one who drew it. The dealing page answers for
// every hand, so nobody can say "Go fish" while holding the rank. 2-6 seats (a hub room holds 5 people). The page side is the offline
// controller (play.js), in room mode.

import { packs } from '@card/shared/cards/ids.js';
import { create, apply, legal, view, score, bookCards } from './rules/fish.js';

/** The game's options for a room's settings */
export const options = (s) => ({ players: s.players, ending: s.rules.ending ?? 'all', after: s.rules.after ?? 'left' });

/** The status line's verb: "Rivet to ask" */
export const verb = 'ask';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { FishGame } = await import('./play.js');
  const o = options(page.net.settings);
  const ctl = new FishGame(app, { mode: 'room', players: o.players, rules: o });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

export const ROOM = {
  seats: { min: 2, max: 6 },
  cardKeys: new Set(['hands', 'stock', 'shown', 'card', 'cards', 'left']),
  historyKeys: new Set(['log']),

  cards: () => packs(1),
  create,
  apply,
  legal,
  view,
  turn: (state) => (state.over ? -1 : state.turn),
  over: (state) => state.over,
  scores: (state) => score(state),
  holds: (state, seat) => state.hands[seat],
  faceUp: (state) => [...state.books.flat().flatMap(bookCards), ...state.shown, ...(state.over ? state.hands.flat() : [])],

  /** The others' hands (in seat order, as dealt) and the stock (top first) */
  hidden(state, v) {
    const out = [];
    state.hands.forEach((h, s) => { if (s !== v) out.push(...h.filter((c) => !state.shown.includes(c))); });
    out.push(...state.stock);
    return out;
  },

  see(e, v, a) {
    if (e.type === 'give' || e.type === 'book') for (const c of e.cards) a.reveal(v, c);
    else if (e.type === 'fish' && (e.lucky || e.seat === v)) a.reveal(v, e.card);
    else if (e.type === 'over') for (const h of e.left) for (const c of h) a.reveal(v, c);
  },

  mask(state, v, a) {
    return {
      ...state,
      hands: state.hands.map((h, s) => (s === v ? h.slice() : a.list(v, h))),
      stock: a.list(v, state.stock),
      shown: state.shown.slice(),
      log: state.log.slice()
    };
  },

  maskEvent(e, v, a) {
    if (e.type === 'fish') return { ...e, card: a.of(v, e.card) };
    return { ...e };
  }
};
