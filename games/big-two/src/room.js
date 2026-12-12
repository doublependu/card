// Big Two in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands. Shown:
// every play (to everyone), and every hand at the end. With three players the spare card is shown to everyone as it goes to the 3♦'s
// holder, so it stays known in that hand. The 3♦ opening is the rules' own check, made by the dealing page like any other. 3 or 4 seats;
// the lowest penalty total wins when someone reaches the target. The page side is the offline controller (play.js), in room mode.

import { newMatch } from '@card/shared/rules/match.js';
import { create, apply, legal, view, score, ALL } from './rules/bigtwo.js';

/** The game's options for a room's settings */
export const options = (s) => ({ players: s.players, passFinal: !!s.rules.passFinal, target: Number(s.rules.target ?? 30) });

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { BigTwoGame } = await import('./play.js');
  const o = options(page.net.settings);
  const ctl = new BigTwoGame(app, { mode: 'room', players: o.players, rules: o });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

const spare = (state) => (state.spare ? [state.spare.card] : []);

export const ROOM = {
  seats: { min: 3, max: 4 },
  cardKeys: new Set(['hands', 'played', 'cards', 'high', 'kicker', 'last', 'card', 'left']),
  historyKeys: new Set(['log']),

  cards: () => ALL.slice(),
  create,
  apply,
  legal,
  view,
  turn: (state) => (state.over ? -1 : state.turn),
  over: (state) => state.over,
  scores: (state) => score(state),
  holds: (state, seat) => state.hands[seat],
  faceUp: (state) => [...state.played, ...spare(state), ...(state.over ? state.hands.flat() : [])],
  // Penalty points: the lowest total wins once someone reaches the target
  newMatch: (s) => newMatch({ players: s.players, target: Number(s.rules.target) || 30, dealer: s.players - 1, lowWins: true }),

  /** The others' hands (in seat order, as dealt), but the spare card everyone saw */
  hidden(state, v) {
    const out = [];
    const known = new Set(spare(state));
    state.hands.forEach((h, s) => { if (s !== v) out.push(...h.filter((c) => !known.has(c))); });
    return out;
  },

  see(e, v, a) {
    if (e.type === 'play') for (const c of e.cards) a.reveal(v, c);
    else if (e.type === 'over') for (const h of e.left) for (const c of h) a.reveal(v, c);
  },

  mask(state, v, a) {
    return { ...structuredClone(state), hands: state.hands.map((h, s) => (s === v ? h.slice() : a.list(v, h))) };
  },

  maskEvent: (e) => structuredClone(e)
};
