// Bridge in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands. Shown:
// every card played; dummy, face up after the opening lead (its cards ride on the dummy event); and, at a claim, every card still held.
// The auction is public. Four seats in two sides, partners opposite: you pick your partner by your seat.
//
// The declarer plays dummy's cards: on dummy's turn the room waits on the declarer (ROOM.turn), and a play the declarer sends is dummy's.
// A human dummy watches. A claim is checked here, by the referee (the dealing page), against every lie of the defenders' cards, with the
// robots' solver: one that could fail is refused, and the declarer plays on. The room's robots play their cards out rather than claim.
//
// The match is the room's: a Chicago (four deals, the vulnerability set for each; a room may play several in a row, its "deals" rule), or a
// rubber. A deal's result (contract, tricks, honours) goes in the log with its ruling (ROOM.result), and the match scores it, as offline.
// The page side is the offline controller (play.js), in room mode.

import { create, apply, legal, view, controllerOf, declarerTricks, tricksLeft } from './rules/bridge.js';
import { sideOf, SEAT_NAMES } from './rules/auction.js';
import {
  honours, newChicago, scoreChicago, CHICAGO_VUL, chicagoDealer, newRubber, scoreRubber, rubberVul
} from './rules/scoring.js';
import { checkClaim } from './bots/decide.js';
import { knownVoids } from './bots/cardplay.js';
import { packs } from '@card/shared/cards/ids.js';

const ALL = packs(1);
const yes = (x) => x !== false && x !== 'false';

const rulesOf = (r) => ({ mode: 'bridge', scoring: r.scoring === 'rubber' ? 'rubber' : 'chicago', honours: yes(r.honours) });

/** Who is vulnerable on the match's next deal: by the deal's place in its Chicago, or by the games each side has in the rubber */
export const vulOf = (m) => (m.kind === 'rubber' ? rubberVul(m) : CHICAGO_VUL[m.played % 4]);
/** Who deals the match's next deal: North, East, South, West in turn (a passed-out Chicago deal is dealt again by the same dealer) */
const dealerOf = (m) => (m.kind === 'rubber' ? (2 + m.dealt) % 4 : chicagoDealer(m.played % 4));

/** The game's options for a room's settings; with the match, the next deal's vulnerability */
export const options = (s, match = null) => ({ ...rulesOf(s.rules), ...(match ? { vul: vulOf(match) } : {}) });

/** The status line's verb: "Rivet to play" (and to call, in the auction) */
export const verb = 'play';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { BridgeGame } = await import('./play.js');
  const ctl = new BridgeGame(app, { mode: 'room', kind: 'bridge', rules: { ...rulesOf(page.net.settings.rules), declareAll: false }, page });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

/** Every card played so far, the trick in progress too */
const played = (s) => [...s.tricks.flatMap((t) => t.plays.flatMap((p) => p.cards)), ...s.trick.flatMap((p) => p.cards)];

/** Why the referee refuses a claim: it could fail if the defenders' cards lie badly (or it's mid-trick); null if it holds */
function claimProblem(state, m) {
  if (state.phase !== 'play' || m.seat !== state.declarer || !(m.tricks >= 0 && m.tricks <= tricksLeft(state))) return null;
  if (state.trick.length) return 'Claim at the start of a trick, before anyone leads to it.';
  const position = { hands: state.hands.map((x) => x.slice()), trump: state.contract.strain, leader: state.turn, trick: [] };
  const voids = knownVoids(view(state, state.declarer)).map((x) => [...x]);
  return checkClaim(position, sideOf(state.declarer), m.tricks, { voids })
    ? null : 'Not yet: if the cards lie badly, the defenders could still take a trick. Play on.';
}

/** The rules' apply, for a room: the declarer's play on dummy's turn is dummy's; claims are checked; the shown cards ride on the events */
function applyRoom(state, m) {
  const move = m.type === 'play' && state.phase === 'play' && state.turn === state.dummy && m.seat === state.declarer ? { ...m, seat: state.dummy } : m;
  if (move.type === 'claim') {
    const why = claimProblem(state, move);
    if (why) return { error: why };
  }
  const r = apply(state, move);
  if (r.error) return r;
  for (const e of r.events) {
    if (e.type === 'dummy') e.cards = r.state.hands[e.seat].slice();
    if (e.type === 'claim') e.hands = r.state.hands.map((x) => x.slice());
  }
  return r;
}

/** A Chicago deal in a room that plays several Chicagos: the deal is scored as the k-th of its four, and the match runs on */
function scoreChicagoDeal(m, contract, tricks) {
  const sub = { kind: 'chicago', played: m.played % 4, partial: m.partial.slice(), totals: [0, 0], rows: [], over: false };
  const row = scoreChicago(sub, contract, tricks, { useHonours: false });
  row.deal = m.played + 1;
  m.partial = sub.over ? [0, 0] : sub.partial;
  m.rows.push(row);
  m.totals[0] += sub.totals[0];
  m.totals[1] += sub.totals[1];
  m.played++;
  if (m.played >= m.deals) m.over = true;
  return row;
}

export const ROOM = {
  seats: { min: 4, max: 4 },
  // `deal` holds the hands as dealt (the result card's four hands): the same stand-ins as `hands`
  cardKeys: new Set(['hands', 'deal', 'cards']),
  historyKeys: new Set(),

  cards: () => ALL.slice(),
  create(o, rng, { deck, dealer }) {
    const { vul = [false, false], ...rules } = o;
    // n: the seats, for the room (its viewers)
    return { ...create({ ...rules, mode: 'bridge' }, rng, { deck, dealer, vul }), n: 4 };
  },
  apply: applyRoom,
  legal,
  view,
  /** Who the room waits on: the caller, or the hand's player (the declarer for dummy) */
  turn: (s) => (s.over ? -1 : s.phase === 'play' ? controllerOf(s, s.turn) : s.phase === 'choose' ? s.declarer : s.turn),
  over: (s) => s.over,
  /** The tricks each side took (the match scores the deal from ROOM.result) */
  scores: (s) => [s.won[0] + s.won[2], s.won[1] + s.won[3]],
  /** The deal's result for the match: the contract, the declaring side's tricks, the honours (and nothing when it was passed out) */
  result: (s) => (s.contract && !s.passedOut
    ? { contract: { ...s.contract }, tricks: declarerTricks(s), honours: s.options.honours ? honours(s.deal, s.contract.strain) : [] }
    : { contract: null }),
  holds: (s, seat) => s.hands[seat],
  faceUp: (s) => (s.claimed ? [...played(s), ...s.hands.flat()] : [...played(s), ...(s.dummyShown && s.dummy >= 0 ? s.hands[s.dummy] : [])]),

  /** A Chicago (in rounds of four deals: the "deals" rule) or a rubber, scored as offline; N-S and E-W are the totals */
  newMatch(s) {
    const r = rulesOf(s.rules);
    const deals = Math.max(4, Math.round((Number(s.rules.deals) || 4) / 4) * 4);
    const m = r.scoring === 'rubber' ? newRubber() : { ...newChicago(), deals };
    return { ...m, dealt: 0, hands: [], players: 4, dealer: 2, winner: -1 };
  },
  addHand(m, scores, result) {
    m.dealt++;
    const c = result?.contract;
    let row = null;
    if (c) {
      row = m.kind === 'rubber' ? scoreRubber(m, c, result.tricks, { useHonours: false }) : scoreChicagoDeal(m, c, result.tricks);
      for (const hn of result.honours ?? []) {
        const side = sideOf(hn.seat);
        row.lines.push([`Honours: ${SEAT_NAMES[hn.seat]} held ${hn.what}`, hn.points, side, 'above']);
        row.scores[side] += hn.points;
        m.totals[side] += hn.points;
      }
    }
    m.hands.push({ row: row ? m.rows.length - 1 : null, passedOut: !c });
    m.dealer = dealerOf(m);
    // The winning side, by one of its seats (South for North-South, West for East-West), for the room's status line
    if (m.over) m.winner = m.totals[0] === m.totals[1] ? -1 : m.totals[0] > m.totals[1] ? 0 : 1;
    return m;
  },

  /** The others' hands, as dealt */
  hidden(s, v) {
    return s.hands.flatMap((h, seat) => (seat === v ? [] : h));
  },

  see(e, v, a) {
    if (e.type === 'play') for (const c of e.cards) a.reveal(v, c);
    else if (e.type === 'dummy') for (const c of e.cards ?? []) a.reveal(v, c);
    else if (e.type === 'claim') for (const h of e.hands ?? []) for (const c of h) a.reveal(v, c);
  },

  mask(s, v, a) {
    return { ...structuredClone(s), hands: s.hands.map((h) => a.list(v, h)), deal: s.deal.map((h) => a.list(v, h)) };
  },

  maskEvent: (e) => structuredClone(e)
};
