// Dou Dizhu in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands and the
// landlord's three cards. Shown: the card turned face up in the deal (everyone sees who has it, so it stays known in that hand); the bids
// (public ops); the landlord's cards once the auction ends, to everyone (or to the landlord alone, as a house rule), so they stay known in
// the landlord's hand; every play; and every hand at the end. Three seats. A deal everyone passes is thrown in: in a room it counts as a
// hand with no score, and doesn't count towards the match's length. The page side is the offline controller (play.js), in room mode.

import { newMatch, addHand, endMatch } from '@card/shared/rules/match.js';
import { create, apply, legal, view, score, ALL, DEFAULT_OPTIONS } from './rules/doudizhu.js';

const reveals = (rules) => rules.reveal !== false && rules.reveal !== 'false';

/** The game's options for a room's settings */
export const options = (s) => ({ reveal: reveals(s.rules), hands: Number(s.rules.hands ?? DEFAULT_OPTIONS.hands) });

/** The status line's verb: "Rivet to play" (and to bid, in the auction) */
export const verb = 'play';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { DoudizhuGame } = await import('./play.js');
  const ctl = new DoudizhuGame(app, { mode: 'room', rules: options(page.net.settings) });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

/** The landlord's three cards: known to everyone once the auction is over (the house rule: to the landlord only) */
const kittyOpen = (state, v) => state.landlord >= 0 && (state.options.reveal || v === state.landlord);
const marker = (state) => (state.marker === null || state.marker === undefined ? [] : [state.marker]);

/** The rules' apply, with the landlord's event saying whether its cards are shown to all (see() has only the event) */
function applyRoom(state, move) {
  const res = apply(state, move);
  if (!res.error) for (const e of res.events) if (e.type === 'landlord') e.reveal = !!state.options.reveal;
  return res;
}

export const ROOM = {
  seats: { min: 3, max: 3 },
  cardKeys: new Set(['hands', 'kitty', 'marker', 'cards', 'last', 'played', 'left']),
  historyKeys: new Set(['log']),

  cards: () => ALL.slice(),
  create: (o, rng, { deck, dealer }) => {
    // The match's length stays out of the hand's state: `hands` there holds cards
    const state = create(o, rng, { deck, dealer });
    state.options = { reveal: state.options.reveal };
    return state;
  },
  apply: applyRoom,
  legal,
  view,
  turn: (state) => (state.over ? -1 : state.turn),
  over: (state) => state.over,
  // A deal thrown in scores nothing
  scores: (state) => score(state) ?? [0, 0, 0],
  holds: (state, seat) => state.hands[seat],
  faceUp: (state) => [...state.played, ...marker(state), ...(kittyOpen(state, -1) ? state.kitty : []), ...(state.over && !state.redeal ? state.hands.flat() : [])],

  /** The match: a set number of hands, the most points wins. A deal everyone passed is on the sheet, but doesn't count. */
  newMatch: (s) => ({ ...newMatch({ players: 3, target: null, dealer: 2 }), length: Number(s.rules.hands ?? DEFAULT_OPTIONS.hands) }),
  addHand(m, scores) {
    const redeal = scores.every((x) => x === 0);
    addHand(m, { scores, note: redeal ? 'thrown in' : '', extra: { redeal } });
    if (m.hands.filter((x) => !x.extra?.redeal).length >= m.length) endMatch(m);
    return m;
  },

  /** The others' hands (in seat order, as dealt) but the face-up card, then the landlord's three */
  hidden(state, v) {
    const out = [];
    const known = new Set(marker(state));
    state.hands.forEach((h, s) => { if (s !== v) out.push(...h.filter((c) => !known.has(c))); });
    out.push(...state.kitty);
    return out;
  },

  see(e, v, a) {
    if (e.type === 'landlord' && (e.reveal || v === e.seat)) for (const c of e.kitty) a.reveal(v, c);
    else if (e.type === 'play') for (const c of e.cards) a.reveal(v, c);
    else if (e.type === 'over' && e.left) for (const h of e.left) for (const c of h) a.reveal(v, c);
  },

  mask(state, v, a) {
    return { ...structuredClone(state), hands: state.hands.map((h, s) => (s === v ? h.slice() : a.list(v, h))), kitty: a.list(v, state.kitty) };
  },

  maskEvent(e, v, a) {
    if (e.type === 'landlord') return { ...e, kitty: a.list(v, e.kitty) };
    return structuredClone(e);
  }
};

