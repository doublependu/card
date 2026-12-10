// Crazy Eights in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands and
// the stock. Shown: a card played (to everyone), a card drawn (to the one who drew it), every hand at the end. The suit an 8 names is
// public. Discards shuffled into a new stock go face down again, with new stand-ins among themselves. 2-5 seats. The page side is the
// offline controller (play.js), in room mode.

import { packs } from '@card/shared/cards/ids.js';
import { create, apply, legal, view, score } from './rules/eights.js';

/** The game's options for a room's settings */
export const options = (s) => ({ players: s.players, draw: s.rules.draw ?? 'one', party: !!s.rules.party, target: Number(s.rules.target ?? 100) });

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { EightsGame } = await import('./play.js');
  const o = options(page.net.settings);
  const ctl = new EightsGame(app, { mode: 'room', players: o.players, rules: o });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

export const ROOM = {
  seats: { min: 2, max: 5 },
  cardKeys: new Set(['hands', 'stock', 'discard', 'drawn', 'card', 'left', 'cards']),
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
  faceUp: (state) => [...state.discard, ...(state.over ? state.hands.flat() : [])],

  /** The others' hands (in seat order, as dealt) and the stock (top first) */
  hidden(state, v) {
    const out = [];
    state.hands.forEach((h, s) => { if (s !== v) out.push(...h); });
    out.push(...state.stock);
    return out;
  },

  see(e, v, a) {
    if (e.type === 'play') a.reveal(v, e.card);
    else if (e.type === 'draw' && e.seat === v) a.reveal(v, e.card);
    else if (e.type === 'refill') a.hide(v, e.cards);
    else if (e.type === 'over') for (const h of e.left) for (const c of h) a.reveal(v, c);
  },

  mask(state, v, a) {
    return {
      ...state,
      hands: state.hands.map((h, s) => (s === v ? h.slice() : a.list(v, h))),
      stock: a.list(v, state.stock),
      discard: state.discard.slice(),
      drawn: state.drawn === null ? null : a.of(v, state.drawn),
      log: state.log.slice()
    };
  },

  maskEvent(e, v, a) {
    if (e.type === 'draw') return { ...e, card: a.of(v, e.card) };
    if (e.type === 'refill') return { type: 'refill', count: e.count };
    return { ...e };
  }
};
