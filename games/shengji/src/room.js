// Tractor (Shengji) in a room: what each page may see (shared/src/net/mask.js says what a game's room.js gives). Hidden: the other hands
// and the kitty. Shown: every declaration's cards (they stay known in the hand that showed them); the kitty cards turned up when nobody
// declared; the kitty, to the starter only, who picks it up; the cards of a failed throw; every play; and the buried eight at the end.
//
// The paced deal runs on the room's clock, and it is one message. The deal's ruling seals each page its 25 cards at once, and card k of
// the deck reaches its seat at the deal's server time + LEAD_MS + k × STEP_MS: every page draws the deal by that clock. Declaring is an
// open phase (ROOM.open): anyone may declare at any moment, and the referee takes a declaration only if its cards had been dealt by the
// move's server time. The table closes the deal LAST_MS after the last card (its own move, seat -1, from the dealing page), and the
// dealing page's robots declare as their cards come (ROOM.openMove), as they do offline.
//
// The match is the room's: both teams' levels, the next starter, who takes the first card. Four seats in two teams, partners opposite.
// The page side is the offline controller (play.js), in room mode.

import { create, apply, legal, view, check, dealTo, ALL, DEFAULT_OPTIONS } from './rules/shengji.js';
import { newMatch, levelFor, settle } from './rules/levels.js';
import { chooseDeclare } from './bots/decide.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { mapCards } from '@card/shared/net/mask.js';

/** The deal's pace on the room's clock: a lead-in for the shuffle, each card, and a last chance to declare after the last */
export const LEAD_MS = 3000;
export const STEP_MS = 90;
export const LAST_MS = 2500;
/** When the deck's k-th card reaches its seat, from the deal's server time */
export const dealTime = (start, k) => start + LEAD_MS + k * STEP_MS;
/** When the table closes the deal */
export const closeTime = (start) => dealTime(start, 100) + LAST_MS;
/** When card c reaches its seat (the kitty's never do) */
const cardTime = (state, c, start) => {
  const k = state.deck.indexOf(c);
  return k >= 0 && k < 100 ? dealTime(start, k) : Infinity;
};
/** How many cards a seat has been dealt by `now` */
export function dealtBy(state, seat, start, now) {
  let n = 0;
  for (let k = 0; k < 100 && dealTime(start, k) <= now; k++) if (dealTo(state, k) === seat) n++;
  return n;
}

const rulesOf = (r) => ({
  levels: ['free', 'must', 'every'].includes(r.levels) ? r.levels : DEFAULT_OPTIONS.levels, simpleA: r.simpleA === true || r.simpleA === 'true',
  short: r.short === true || r.short === 'true'
});

/** The game's options for a room's settings; with the match, the level this hand is played at and its starter (-1 in the first hand) */
export const options = (s, match = null) => ({ ...rulesOf(s.rules), ...(match ? { level: levelFor(match), starter: match.starter } : {}) });

/** The status line's verb, and what the deal is called while anyone may declare */
export const verb = 'play';
export const openText = 'dealing: show a level card to declare trumps';

/** The controller that draws a room's table on this page */
export async function controller(app, page) {
  const { ShengjiGame } = await import('./play.js');
  const ctl = new ShengjiGame(app, { mode: 'room', rules: rulesOf(page.net.settings.rules), page, pace: { dealTime, closeTime } });
  ctl.hints = page.net.settings.hints;
  return ctl;
}

/** The cards everyone has seen: the plays, the declarations, the kitty turned up, a failed throw's cards; at the end the buried eight */
function known(s) {
  const out = new Set([...s.tricks.flatMap((t) => t.plays.flatMap((p) => p.cards)), ...s.trick.flatMap((p) => p.cards)]);
  for (const d of s.declarations) for (const c of d.cards) out.add(c);
  for (const c of s.flipped?.cards ?? []) out.add(c);
  for (const p of s.penalties) for (const c of p.tried) out.add(c);
  if (s.over) for (const c of s.buried) out.add(c);
  return [...out];
}

/** The rules' apply, for a room: the deal is the table's, on its clock; a declaration counts once its cards have been dealt */
function applyRoom(state, m, rng, ctx = {}) {
  if (m.type === 'deal') return { error: 'In a room the cards are dealt by the clock.' };
  if (Number.isFinite(ctx.ts) && Number.isFinite(ctx.start)) {
    if (m.type === 'declare') {
      if (ctx.ts > closeTime(ctx.start)) return { error: 'The deal is over: declaring has closed.' };
      if ((m.cards ?? []).some((c) => !(cardTime(state, c, ctx.start) <= ctx.ts))) return { error: 'That card hadn’t reached you yet.' };
    }
    if (m.type === 'close' && ctx.ts < closeTime(ctx.start)) return { error: 'Still dealing.' };
  }
  return apply(state, m);
}

/** A robot's view at the deal with only the cards it has been dealt so far */
function viewAt(full, seat, n) {
  return { ...view(full, seat), hand: full.hands[seat].slice(0, n) };
}

export const ROOM = {
  seats: { min: 4, max: 4 },
  cardKeys: new Set(['hands', 'deck', 'kitty', 'buried', 'cards', 'card', 'tried', 'played']),
  historyKeys: new Set(),

  cards: () => ALL.slice(),
  /** The whole deal at once (the clock paces it): 25 to each seat from `dealer`, who takes the first card, and the kitty's 8 */
  create(o, rng, { deck, dealer }) {
    const { level = 0, starter = -1, ...rules } = o;
    const s = create(rules, rng, { deck, first: dealer, level, starter });
    for (let k = 0; k < 100; k++) s.hands[dealTo(s, k)].push(s.deck[k]);
    s.dealt = 100;
    return { ...s, n: 4 };
  },
  apply: applyRoom,
  legal,
  /** legal() is a spread of plays and burials: a robot's own pick (a throw, its eight to bury) is taken if the rules take it */
  valid: (s, m) => (m.type === 'play' || m.type === 'bury') && !check(s, m),
  view,
  turn: (s) => (s.over || s.phase === 'deal' ? -1 : s.turn),
  over: (s) => s.over,
  /** The deal is an open phase: anyone may declare */
  open: (s) => !s.over && s.phase === 'deal',
  /** The defenders' points, to their team (nothing for a hand dealt again) */
  scores: (s) => {
    const out = [0, 0];
    if (!s.redeal && s.starter >= 0) out[1 - (s.starter & 1)] = s.points;
    return out;
  },
  result: (s) => (s.redeal || s.starter < 0
    ? { redeal: true }
    : { starter: s.starter, level: s.level, points: s.points, trump: s.trump, kittyBonus: s.kittyBonus, multiplier: s.multiplier, penalties: s.penalties.length }),
  /** A seat's own cards: its hand, and for the starter the eight it buried */
  holds: (s, seat) => (seat === s.starter && s.phase !== 'deal' ? [...s.hands[seat], ...s.buried] : s.hands[seat]),
  faceUp: known,

  /** On the dealing page, in the deal: a robot's declaration as its cards come (and once more after the last), or the table's close */
  openMove(full, { now, start, robots = [], persona = () => ({}) }) {
    if (!ROOM.open(full) || !Number.isFinite(start)) return null;
    const last = now >= dealTime(start, 99);
    for (const seat of robots) {
      const n = dealtBy(full, seat, start, now);
      if (!n) continue;
      const m = chooseDeclare(viewAt(full, seat, n), persona(seat), seededRng(`${start}-${seat}-${n}-${last}`));
      if (m?.cards?.length) return { type: 'declare', seat, cards: m.cards.slice() };
    }
    return now >= closeTime(start) ? { type: 'close', seat: -1 } : null;
  },
  /** The table's moves, for the property tests (no clock there) */
  tableMoves: (s) => (ROOM.open(s) ? [{ type: 'close', seat: -1 }] : []),

  /** The match: both teams' levels (the totals), the starter, who takes the first card; a hand nobody declared in is dealt again */
  newMatch(s) {
    const r = rulesOf(s.rules);
    const m = newMatch(r);
    return { ...m, opts: r, players: 4, dealer: 0, totals: m.levels.slice() };
  },
  addHand(m, scores, result) {
    if (!result || result.redeal) {
      m.hands.push({ redeal: true });
      m.dealer = (m.dealer + 1) % 4;
    } else {
      const row = settle(m, { starter: result.starter, level: result.level, points: result.points, trump: result.trump }, m.opts);
      row.kittyBonus = result.kittyBonus;
      row.penalties = result.penalties;
      m.dealer = m.starter;
    }
    m.totals = m.levels.slice();
    return m;
  },

  /** What a viewer can't see at the deal, in the deck's order: the other hands and the kitty */
  hidden(s, v) {
    const own = new Set(v >= 0 ? s.hands[v] : []);
    return s.deck.filter((c) => !own.has(c));
  },

  see(e, v, a) {
    const show = (cards) => { for (const c of cards ?? []) a.reveal(v, c); };
    if (e.type === 'declare' || e.type === 'flip' || e.type === 'play') show(e.cards);
    else if (e.type === 'kitty' && v === e.seat) show(e.cards);
    else if (e.type === 'throw-failed') show(e.tried);
    else if (e.type === 'over') show(e.kitty);
  },

  mask: (s, v, a) => mapCards(s, (c) => a.of(v, c), ROOM.cardKeys, ROOM.historyKeys),
  maskEvent: (e, v, a) => mapCards(e, (c) => a.of(v, c), ROOM.cardKeys)
};
