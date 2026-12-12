// Guandan in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands. Shown: the
// card turned up in the first hand's deal (everyone sees who has it, so it stays known in that hand); every tribute card and every card
// given back, face up as it crosses (they stay known in the hands that take them); every play; and every hand at the end. Four seats, in
// two teams: partners sit opposite, so you pick your partner by your seat. The match is Guandan's own: each team's level, the declarers,
// the last hand's finishing order (who pays tribute) and the tries at A. It's plain data in the room's log, so on a server that keeps
// rooms a match can carry on another day. The page side is the offline controller (play.js), in room mode.

import { create, apply, legal, view, ALL, DEFAULT_OPTIONS } from './rules/guandan.js';
import { newMatch, addResult, handLevel } from './rules/levels.js';

const rulesOf = (r) => ({
  jump: Number(r.jump ?? DEFAULT_OPTIONS.jump), simpleA: !!r.simpleA, short: !!r.short, returnRule: r.returnRule ?? DEFAULT_OPTIONS.returnRule
});

/** The game's options for a room's settings; with the match, the level the next hand is played at and the last finishing order */
export const options = (s, match = null) => ({ ...rulesOf(s.rules), ...(match ? { level: handLevel(match), previous: match.previous } : {}) });

/** The status line's verb: "Rivet to play" */
export const verb = 'play';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { GuandanGame } = await import('./play.js');
  const ctl = new GuandanGame(app, { mode: 'room', rules: rulesOf(page.net.settings.rules), page });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

/** The cards everyone has seen in someone's hand: the turned-up card, and the tribute paid and given back */
function known(state) {
  const out = state.turnUp === null || state.turnUp === undefined ? [] : [state.turnUp];
  const t = state.tribute;
  if (t) out.push(...Object.values(t.paid), ...t.returned.map((g) => g.card));
  return out;
}

/** Each seat's place in the finishing order (1-4): a hand's "scores" in a room, from which the match takes the order */
const placesOf = (order) => [0, 1, 2, 3].map((s) => order.indexOf(s) + 1);
const orderOf = (places) => [0, 1, 2, 3].sort((a, b) => places[a] - places[b]);
/** The deal goes round from the last hand's last player (as offline) */
const dealerAfter = (order) => (order[3] + 3) % 4;
/** What the room's log shows as each seat's total: its team's level */
const totalsOf = (m) => [0, 1, 2, 3].map((s) => m.levels[s % 2]);

export const ROOM = {
  seats: { min: 4, max: 4 },
  cardKeys: new Set(['hands', 'played', 'cards', 'last', 'turnUp', 'paid', 'card', 'left', 'wilds']),
  historyKeys: new Set(['log']),

  cards: () => ALL.slice(),
  create(o, rng, { deck, dealer }) {
    const { level = 0, previous = null, ...rules } = o;
    return create(rules, rng, { deck, dealer, level, previous });
  },
  apply,
  legal,
  view,
  turn: (state) => (state.over ? -1 : state.turn),
  over: (state) => state.over,
  scores: (state) => placesOf(state.order),
  holds: (state, seat) => state.hands[seat],
  faceUp: (state) => [...state.played, ...known(state), ...(state.over ? state.hands.flat() : [])],

  /** Guandan's match: both teams' levels (and the declarers, the tries at A, the last finishing order), with the deal going round */
  newMatch(s) {
    const opts = rulesOf(s.rules);
    const m = newMatch(opts);
    return { ...m, players: 4, dealer: 3, opts, totals: totalsOf(m), target: null };
  },
  addHand(m, places) {
    const order = orderOf(places);
    addResult(m, order, m.opts);
    m.dealer = dealerAfter(order);
    m.totals = totalsOf(m);
    return m;
  },

  /** The others' hands (in seat order, as dealt), but the card turned up in the deal */
  hidden(state, v) {
    const out = [];
    const seen = new Set(known(state));
    state.hands.forEach((h, s) => { if (s !== v) out.push(...h.filter((c) => !seen.has(c))); });
    return out;
  },

  see(e, v, a) {
    if (e.type === 'tribute' || e.type === 'return') a.reveal(v, e.card);
    else if (e.type === 'play') for (const c of e.cards) a.reveal(v, c);
    else if (e.type === 'over') for (const h of e.left) for (const c of h) a.reveal(v, c);
  },

  mask(state, v, a) {
    return { ...structuredClone(state), hands: state.hands.map((h, s) => (s === v ? h.slice() : a.list(v, h))) };
  },

  maskEvent: (e) => structuredClone(e)
};
